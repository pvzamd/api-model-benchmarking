/// <reference types="node" />
import "dotenv/config";
import { OpenRouter } from "@openrouter/sdk";
import Groq from "groq-sdk";

const PROMPT = "write english alphabets in smallcase";
const REASONING_EFFORT = "low" as const;

const openrouter = new OpenRouter({
    apiKey: process.env.OPEN_ROUTER_KEY, // Matches your .env variable name
});

const groq = new Groq();

interface ProviderStats {
    provider: string;
    model: string;
    ttftMs: number | null;
    totalTimeMs: number;
    promptTokens?: number | undefined;
    completionTokens?: number | undefined;
    reasoningTokens?: number | undefined;
    cachedTokens?: number | undefined;
    totalTokens?: number | undefined;
    tokensPerSec?: string | undefined;
    groqTotalTimeSec?: number | undefined;
    error?: string | undefined;
}

async function runOpenRouter(): Promise<ProviderStats> {
    const model = "meta/muse-ember-1.1:free";
    console.log(`=== OpenRouter (${model}) ===`);
    const start = Date.now();
    let ttftMs: number | null = null;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let reasoningTokens: number | undefined;
    let totalTokens: number | undefined;

    try {
        const stream = await openrouter.chat.send({
            chatRequest: {
                model,
                messages: [{ role: "user", content: PROMPT }],
                reasoning: { effort: REASONING_EFFORT }, // "low" saves free tokens & speeds up visible text
                maxCompletionTokens: 2000,
                stream: true,
            },
        });

        for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content;
            if (content) {
                if (ttftMs === null) ttftMs = Date.now() - start;
                process.stdout.write(content);
            }

            if (chunk.usage) {
                promptTokens = chunk.usage.promptTokens;
                completionTokens = chunk.usage.completionTokens;
                reasoningTokens = chunk.usage.completionTokensDetails?.reasoningTokens ?? 0;
                totalTokens = chunk.usage.totalTokens;
            }
        }
        console.log();

        return {
            provider: "OpenRouter",
            model,
            ttftMs,
            totalTimeMs: Date.now() - start,
            promptTokens,
            completionTokens,
            reasoningTokens,
            totalTokens,
        };
    } catch (err) {
        console.log();
        return {
            provider: "OpenRouter",
            model,
            ttftMs,
            totalTimeMs: Date.now() - start,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

async function runGroq(): Promise<ProviderStats> {
    const model = "openai/gpt-oss-20b";
    console.log(`\n=== Groq (${model}) ===`);
    const start = Date.now();
    let ttftMs: number | null = null;
    let finalUsage: Groq.CompletionUsage | null = null;

    try {
        const stream = await groq.chat.completions.create({
            messages: [{ role: "user", content: PROMPT }],
            model,
            reasoning_effort: REASONING_EFFORT, // Options: "low", "medium" (default), "high"
            stream: true,
        });

        for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content;
            if (content) {
                if (ttftMs === null) ttftMs = Date.now() - start;
                process.stdout.write(content);
            }

            // Groq attaches usage metadata to the final chunk under x_groq.usage or chunk.usage
            const usage =
                chunk.x_groq?.usage ??
                (chunk as typeof chunk & { usage?: Groq.CompletionUsage | null }).usage;
            if (usage) {
                finalUsage = usage;
            }
        }
        console.log();

        const tokensPerSec = finalUsage?.completion_time
            ? (finalUsage.completion_tokens / finalUsage.completion_time).toFixed(1)
            : undefined;

        return {
            provider: "Groq",
            model,
            ttftMs,
            totalTimeMs: Date.now() - start,
            promptTokens: finalUsage?.prompt_tokens,
            completionTokens: finalUsage?.completion_tokens,
            reasoningTokens: finalUsage?.completion_tokens_details?.reasoning_tokens ?? (finalUsage ? 0 : undefined),
            cachedTokens: finalUsage?.prompt_tokens_details?.cached_tokens ?? (finalUsage ? 0 : undefined),
            totalTokens: finalUsage?.total_tokens,
            tokensPerSec,
            groqTotalTimeSec: finalUsage?.total_time,
        };
    } catch (err) {
        console.log();
        return {
            provider: "Groq",
            model,
            ttftMs,
            totalTimeMs: Date.now() - start,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

function printStats(stats: ProviderStats) {
    console.log(`\n--- ${stats.provider} (${stats.model}) ---`);
    if (stats.error) {
        console.log(`Error: ${stats.error}`);
        console.log(`Elapsed before error: ${stats.totalTimeMs}ms`);
        return;
    }

    console.log(`TTFT: ${stats.ttftMs ?? "N/A"}ms | Total Time: ${stats.totalTimeMs}ms`);
    if (stats.promptTokens !== undefined) {
        console.log("Prompt Tokens:", stats.promptTokens);
    }
    if (stats.completionTokens !== undefined) {
        console.log("Completion Tokens:", stats.completionTokens);
    }
    if (stats.reasoningTokens !== undefined) {
        console.log("  └─ Reasoning Tokens:", stats.reasoningTokens);
    }
    if (stats.cachedTokens !== undefined) {
        console.log("Cached Input Tokens:", stats.cachedTokens);
    }
    if (stats.totalTokens !== undefined) {
        console.log("Total Tokens:", stats.totalTokens);
    }
    if (stats.tokensPerSec !== undefined) {
        const totalTimeStr =
            stats.groqTotalTimeSec !== undefined ? `${stats.groqTotalTimeSec.toFixed(3)}s` : "N/A";
        console.log(`Generation Speed: ${stats.tokensPerSec} tokens/sec (${totalTimeStr} total)`);
    }
}

async function main() {
    const openrouterStats = await runOpenRouter();
    const groqStats = await runGroq();

    console.log("\n=== Stats ===");
    printStats(openrouterStats);
    printStats(groqStats);
}

main();
