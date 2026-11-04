import {
  generateText,
  stepCountIs,
  streamText,
  type ModelMessage,
} from "ai";

import type { BuiltProviderRequest } from "@/orchestrator/harnessContextTypes";
import {
  createHarnessToolsWithExecute,
  type HarnessToolExecutorDeps,
} from "@/orchestrator/harnessTools";
import { createLanguageModel } from "@/orchestrator/languageModelFactory";
import type {
  ProviderClient,
  ProviderStreamCallbacks,
  ProviderStreamResult,
} from "@/orchestrator/providerClient";
import { normalizeStepToolResults } from "@/orchestrator/toolResults";
import type { ProviderProfileKind } from "@/orchestrator/providerSettings";

export interface AiSdkProviderClientConfig {
  providerKind?: ProviderProfileKind;
  providerName: string;
  baseURL: string;
  model: string;
  apiKey?: string;
  temperature?: number;
  maxOutputTokens?: number;
  streamingEnabled?: boolean;
  reasoningEffort?: "none" | "low" | "medium" | "high" | "xhigh" | "max";
  thinkingEnabled?: boolean;
  showReasoning?: boolean;
  toolChoice?: "auto" | "required" | "none";
  harnessDeps: HarnessToolExecutorDeps;
}

function normalizeFinishReason(
  finishReason: string | undefined,
): ProviderStreamResult["finishReason"] {
  return finishReason === "tool-calls" ? "tool_calls" : "stop";
}

function toModelMessages(request: BuiltProviderRequest): ModelMessage[] {
  return request.messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}

export class AiSdkProviderClient implements ProviderClient {
  private readonly config: AiSdkProviderClientConfig;

  public constructor(config: AiSdkProviderClientConfig) {
    this.config = config;
  }

  public async stream(
    request: BuiltProviderRequest,
    callbacks: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const providerKind = this.config.providerKind ?? "openai-compatible";

    const toolsWithExecute = createHarnessToolsWithExecute(
      this.config.harnessDeps,
      {
        requestId: request.metadata.request_id,
        contextVersion: request.metadata.context_version,
        stateHash: request.metadata.state_hash,
      },
    );

    const eff = this.config.reasoningEffort;
    const thinkingType =
      this.config.thinkingEnabled !== undefined
        ? this.config.thinkingEnabled
          ? "enabled"
          : "disabled"
        : eff === "none"
          ? "disabled"
          : undefined;

    const hasThinking = thinkingType !== undefined;
    const supportsEffort = providerKind !== "anthropic-messages";
    const hasEffort =
      supportsEffort && eff !== undefined && eff !== "none";

    const providerOptionsKey =
      providerKind === "deepseek"
        ? "deepseek"
        : providerKind === "openai-responses"
          ? "openai"
          : this.config.providerName;
    const supportsThinking =
      providerKind === "openai-compatible" || providerKind === "deepseek";

    const modelOptions = {
      model: createLanguageModel({ ...this.config, providerKind }),
      messages: toModelMessages(request),
      tools: toolsWithExecute,
      ...(this.config.toolChoice !== undefined
        ? { toolChoice: this.config.toolChoice }
        : {}),
      stopWhen: stepCountIs(8),
      temperature: this.config.temperature,
      maxOutputTokens: this.config.maxOutputTokens,
      ...(hasEffort || (hasThinking && supportsThinking)
        ? {
            providerOptions: {
              [providerOptionsKey]: {
                ...(hasEffort ? ({ reasoningEffort: eff } as const) : {}),
                ...(hasThinking && supportsThinking
                  ? ({ thinking: { type: thinkingType } } as const)
                  : {}),
              },
            },
          }
        : {}),
    };

    const toolResults: ProviderStreamResult["toolResults"] = [];

    if (this.config.streamingEnabled === false) {
      const result = (await generateText({
        ...modelOptions,
        onStepFinish: (event) => {
          toolResults.push(...normalizeStepToolResults(event));
        },
      })) as {
        text?: string;
        finishReason?: string;
        toolCalls?: Array<{
          toolName?: string;
          toolCallId?: string;
          input?: unknown;
        }>;
      };

      if (result.text && result.text.length > 0) {
        await callbacks.onTextChunk(result.text);
      }

      const nonStreamMetadata = (
        result as unknown as { providerMetadata?: Record<string, unknown> }
      ).providerMetadata;

      return {
        finishReason: normalizeFinishReason(result.finishReason),
        toolResults,
        providerMetadata: nonStreamMetadata,
      };
    }

    const result = streamText({
      ...modelOptions,
      onStepFinish: (event) => {
        toolResults.push(...normalizeStepToolResults(event));
      },
    });

    let finishReason: string | undefined;

    for await (const part of result.fullStream) {
      const streamPart = part as {
        type: string;
        text?: string;
        toolName?: string;
        toolCallId?: string;
        input?: unknown;
        finishReason?: string;
      };

      if (streamPart.type === "text-delta" && streamPart.text !== undefined) {
        await callbacks.onTextChunk(streamPart.text);
      }

      if (streamPart.type === "text" && streamPart.text !== undefined) {
        await callbacks.onTextChunk(streamPart.text);
      }

      if (
        streamPart.type === "reasoning" &&
        streamPart.text !== undefined &&
        this.config.showReasoning !== false
      ) {
        await callbacks.onReasoningChunk?.(streamPart.text);
      }

      if (streamPart.type === "finish") {
        finishReason = streamPart.finishReason;
      }

      if (streamPart.type === "error") {
        const error = (streamPart as { error?: unknown }).error;
        throw error instanceof Error ? error : new Error(String(error));
      }
    }

    return {
      finishReason: normalizeFinishReason(finishReason),
      toolResults,
      providerMetadata: (
        result as unknown as { providerMetadata?: Record<string, unknown> }
      ).providerMetadata,
    };
  }
}
