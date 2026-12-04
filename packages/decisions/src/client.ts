import type {
  DecisionAnswer,
  DecisionClient,
  DecisionRequest,
  DecisionResult,
} from "./types.js";

export interface OpenRouterDecisionClientOptions {
  /** The model, in the provider/model form the endpoint expects. */
  model: string;
  /** The credential. Never logged, never written to the repository. */
  apiKey: string;
  /** The decisions endpoint. */
  endpoint?: string;
  /** The wall clock for one call. */
  timeoutMs?: number;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
}

const DEFAULT_ENDPOINT = "https://openrouter.ai/api/alpha/decisions";

/**
 * The OpenRouter decisions client.
 *
 * The endpoint takes a state and a set of typed questions, and answers each
 * one with a probability or a distribution. Many questions go in one call,
 * which is what makes the tier affordable: the state is shared, so a thousand
 * questions about one repository cost a few cents.
 */
export class OpenRouterDecisionClient implements DecisionClient {
  readonly name = "openrouter";
  readonly model: string;
  private readonly options: OpenRouterDecisionClientOptions;

  constructor(options: OpenRouterDecisionClientOptions) {
    this.options = options;
    this.model = options.model;
  }

  async decide(request: DecisionRequest): Promise<DecisionResult> {
    const endpoint = this.options.endpoint ?? DEFAULT_ENDPOINT;
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs ?? 60_000,
    );
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          state: request.state,
          // The endpoint takes the questions as a record keyed by question id,
          // not as an array.
          questions: Object.fromEntries(
            request.questions.map((question) => [question.id, question]),
          ),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(
          `the decisions endpoint answered ${response.status}: ${body.slice(0, 300)}`,
        );
      }
      const payload = (await response.json()) as {
        model?: string;
        answers?: Record<string, DecisionAnswer>;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cost?: number;
        };
      };
      return {
        model: payload.model ?? this.model,
        answers: payload.answers ?? {},
        usage: {
          inputTokens: payload.usage?.input_tokens ?? 0,
          outputTokens: payload.usage?.output_tokens ?? 0,
          cost: payload.usage?.cost ?? 0,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
