import fs from "node:fs";
import util from "node:util";
import "dotenv/config";
import Groq from "groq-sdk";
import { OpenRouter } from "@openrouter/sdk";
import { GoogleGenAI } from "@google/genai";
import { prompt, imageBase64 } from "./prompt.js";

const groq = new Groq();
const openrouter = new OpenRouter({
    apiKey: process.env.OPEN_ROUTER_KEY,
});
const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_FREE });
// 1. Add or edit short aliases for Groq models here
const GROQ_MODELS = {
    gpt20b: { id: "openai/gpt-oss-20b", vision: false },
    gpt120b: { id: "openai/gpt-oss-120b", vision: false },
    qwen: { id: "qwen/qwen3.8-27b", vision: true },
};

// 2. Add or edit short aliases for OpenRouter models here
const OPENROUTER_MODELS = {
    meta: { id: "meta/muse-ember-1.1:free", reasoning: true, vision: true },
    nvidia: { id: "nvidia/nemotron-3-ultra-550b-a55b:free", reasoning: true, vision: false },
    nvidiavl: { id: "nvidia/nemotron-3.5-super-vl:free", reasoning: true, vision: true }, // optional backup
    flint: { id: "recursive/flint-v1.1:free", reasoning: true, vision: false },
    // gemma: { id: "google/gemma-4-31b-it:free", reasoning: false, vision: true }, // dead 100% unavailable
    auto: { id: "openrouter/free", reasoning: false, vision: true },
};

// 2. Add or edit short aliases for Gemini
const GEMINI_MODELS = {
    hydrogen: { id: "gemini-4-hydrogen", vision: true, thinkingLevel: "low" },
    flash: { id: "gemini-3.8-flash", vision: true, thinkingLevel: "low" },
    flashlite: { id: "gemini-3.5-flash-lite", vision: true, thinkingLevel: null },
};

// 3. Parse CLI arguments
const rawArgs = process.argv.slice(2);
let runAllGroq = false;
let runAllOpenRouter = false;
let runAllGemini = false;
const selectedGroqAliases = new Set();
const selectedOpenRouterAliases = new Set();
const selectedGeminiAliases = new Set();

const isProviderKeyword = (val) => ["groq", "openrouter", "gemini"].includes(val);

for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i].toLowerCase();
    const cleanArg = arg.replace(/^--/, "");

    if (arg === "--groq" || arg === "groq") {
        const next = rawArgs[i + 1]?.toLowerCase();
        if (next && !next.startsWith("--") && !isProviderKeyword(next)) {
            next.split(",").forEach((alias) => selectedGroqAliases.add(alias.trim()));
            i++;
        } else {
            runAllGroq = true;
        }
    } else if (arg.startsWith("--groq=")) {
        const val = arg.split("=")[1];
        val.split(",").forEach((alias) => selectedGroqAliases.add(alias.trim().toLowerCase()));
    } else if (arg === "--openrouter" || arg === "openrouter") {
        const next = rawArgs[i + 1]?.toLowerCase();
        if (next && !next.startsWith("--") && !isProviderKeyword(next)) {
            next.split(",").forEach((alias) => selectedOpenRouterAliases.add(alias.trim()));
            i++;
        } else {
            runAllOpenRouter = true;
        }
    } else if (arg.startsWith("--openrouter=")) {
        const val = arg.split("=")[1];
        val.split(",").forEach((alias) => selectedOpenRouterAliases.add(alias.trim().toLowerCase()));
    } else if (arg === "--gemini" || arg === "gemini") { // <-- ADD BLOCK
        const next = rawArgs[i + 1]?.toLowerCase();
        if (next && !next.startsWith("--") && !isProviderKeyword(next)) {
            next.split(",").forEach((alias) => selectedGeminiAliases.add(alias.trim()));
            i++;
        } else {
            runAllGemini = true;
        }
    } else if (arg.startsWith("--gemini=")) {
        const val = arg.split("=")[1];
        val.split(",").forEach((alias) => selectedGeminiAliases.add(alias.trim().toLowerCase()));
    } else if (GROQ_MODELS[cleanArg]) {
        selectedGroqAliases.add(cleanArg);
    } else if (OPENROUTER_MODELS[cleanArg]) {
        selectedOpenRouterAliases.add(cleanArg);
    } else if (GEMINI_MODELS[cleanArg]) { // <-- ADD
        selectedGeminiAliases.add(cleanArg);
    }
}

// Create timestamped log file: e.g. prompt-2026-12-14T18-48-00.txt
const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const logFileName = `prompt-${timestamp}.txt`;
const logStream = fs.createWriteStream(logFileName, { flags: "a" });

// Mirror both stdout and stderr to the file without changing console behavior
const origStdoutWrite = process.stdout.write.bind(process.stdout);
const origStderrWrite = process.stderr.write.bind(process.stderr);

process.stdout.write = (chunk, encoding, callback) => {
    const cleanText = util.stripVTControlCharacters(String(chunk));
    logStream.write(cleanText);
    return origStdoutWrite(chunk, encoding, callback);
};

process.stderr.write = (chunk, encoding, callback) => {
    const cleanText = util.stripVTControlCharacters(String(chunk));
    logStream.write(cleanText);
    return origStderrWrite(chunk, encoding, callback);
};

// If no flags are passed at all, run ALL Groq + ALL OpenRouter models
const noFlagsPassed = !runAllGroq && !runAllOpenRouter && !runAllGemini && selectedGroqAliases.size === 0 && selectedOpenRouterAliases.size === 0 && selectedGeminiAliases.size === 0;

if (noFlagsPassed) {
    runAllGroq = true;
    runAllOpenRouter = true;
    runAllGemini = true;
}

const stats = [];

function buildGroqContent() {
    if (!imageBase64) return prompt;
    return [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: imageBase64 } },
    ];
}

async function runGroq(alias, modelConfig) {
    const model = typeof modelConfig === "string" ? modelConfig : modelConfig.id;
    const supportsVision = typeof modelConfig === "object" ? modelConfig.vision : false;

    if (imageBase64 && !supportsVision) {
        console.log(`\n[GROQ: ${alias}] Skipped (does not support image input)`);
        return;
    }

    console.log(`\n==================== [GROQ: ${alias}] ${model} ====================`);

    const start = Date.now();
    let ttft = null;
    let usage = null;

    const stream = await groq.chat.completions.create({
        messages: [{ role: "user", content: buildGroqContent() }],
        model,
        max_tokens: 900,
        reasoning_effort: "low",
        stream: true,
    });

    for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || "";
        if (content) {
            if (ttft === null) ttft = Date.now() - start;
            process.stdout.write(content);
        }

        const chunkUsage = chunk.x_groq?.usage ?? chunk.usage;
        if (chunkUsage) usage = chunkUsage;
    }

    const totalTime = Date.now() - start;
    console.log("\n");

    const outputTokens = usage?.completion_tokens ?? 0;
    const genTimeSec = usage?.completion_time ?? totalTime / 1000;

    stats.push({
        Provider: "Groq",
        Alias: alias,
        Model: model,
        "TTFT (ms)": ttft ?? "N/A",
        "Total (ms)": totalTime,
        "Input Tokens": usage?.prompt_tokens ?? 0,
        "Cached Tokens": usage?.prompt_tokens_details?.cached_tokens ?? 0,
        "Output Tokens": outputTokens,
        "Reasoning Tokens": usage?.completion_tokens_details?.reasoning_tokens ?? 0,
        "Total Tokens": usage?.total_tokens ?? 0,
        "Speed (tok/s)": genTimeSec > 0 ? Number((outputTokens / genTimeSec).toFixed(1)) : "N/A",
    });
}

function buildOpenRouterContent() {
    if (!imageBase64) return prompt;
    return [
        { type: "text", text: prompt },
        { type: "image_url", imageUrl: { url: imageBase64 } }, // @openrouter/sdk uses camelCase
    ];
}

async function runOpenRouter(alias, modelConfig) {
    const requestedModel = typeof modelConfig === "string" ? modelConfig : modelConfig.id;
    const supportsReasoning = typeof modelConfig === "object" ? modelConfig.reasoning : false;
    const supportsVision = typeof modelConfig === "object" ? modelConfig.vision : false;

    if (imageBase64 && !supportsVision) {
        console.log(`\n[OPENROUTER: ${alias}] Skipped (does not support image input)`);
        return;
    }

    console.log(`\n================= [OPENROUTER: ${alias}] ${requestedModel} =================`);

    const start = Date.now();
    let ttft = null;
    let usage = null;
    let actualModel = requestedModel;

    const chatRequest = {
        model: requestedModel,
        messages: [{ role: "user", content: buildOpenRouterContent() }],
        maxCompletionTokens: supportsReasoning ? 4096 : 2000,
        stream: true,
    };

    if (supportsReasoning) {
        chatRequest.reasoning = { effort: "low" };
    }

    const stream = await openrouter.chat.send({ chatRequest });

    for await (const chunk of stream) {
        if (chunk.model) actualModel = chunk.model;

        const content = chunk.choices[0]?.delta?.content;
        if (content) {
            if (ttft === null) ttft = Date.now() - start;
            process.stdout.write(content);
        }

        if (chunk.usage) usage = chunk.usage;
    }

    const totalTime = Date.now() - start;
    console.log("\n");

    const outputTokens = usage?.completionTokens ?? 0;
    const totalSec = totalTime / 1000;

    stats.push({
        Provider: "OpenRouter",
        Alias: alias,
        Model: actualModel,
        "TTFT (ms)": ttft ?? "N/A",
        "Total (ms)": totalTime,
        "Input Tokens": usage?.promptTokens ?? 0,
        "Cached Tokens": usage?.promptTokensDetails?.cachedTokens ?? 0,
        "Output Tokens": outputTokens,
        "Reasoning Tokens": usage?.completionTokensDetails?.reasoningTokens ?? 0,
        "Total Tokens": usage?.totalTokens ?? 0,
        "Speed (tok/s)": totalSec > 0 ? Number((outputTokens / totalSec).toFixed(1)) : "N/A",
    });
}

function buildGeminiContent() {
    if (!imageBase64) return [prompt];

    // Strip "data:image/...;base64," prefix if present in prompt.js
    const mimeMatch = imageBase64.match(/^data:(image\/\w+);base64,/);
    const mimeType = mimeMatch ? mimeMatch[1] : "image/png";
    const cleanData = imageBase64.replace(/^data:image\/\w+;base64,/, "");

    return [
        prompt,
        {
            inlineData: {
                data: cleanData,
                mimeType,
            },
        },
    ];
}

async function runGemini(alias, modelConfig) {
    const model = typeof modelConfig === "string" ? modelConfig : modelConfig.id;
    const supportsVision = typeof modelConfig === "object" ? modelConfig.vision : true;
    const thinkingLevel = typeof modelConfig === "object" ? modelConfig.thinkingLevel : "low";

    if (imageBase64 && !supportsVision) {
        console.log(`\n[GEMINI: ${alias}] Skipped (does not support image input)`);
        return;
    }

    console.log(`\n=================== [GEMINI: ${alias}] ${model} ===================`);

    const start = Date.now();
    let ttft = null;
    let usage = null;

    const stream = await gemini.models.generateContentStream({
        model,
        contents: buildGeminiContent(),
        config: {
            maxOutputTokens: 4096,
            ...(thinkingLevel && { thinkingConfig: { thinkingLevel } }),
        },
    });

    for await (const chunk of stream) {
        if (chunk.text) {
            if (ttft === null) ttft = Date.now() - start;
            process.stdout.write(chunk.text);
        }
        if (chunk.usageMetadata) usage = chunk.usageMetadata;
    }

    const totalTime = Date.now() - start;
    console.log("\n");

    const outputTokens = usage?.candidatesTokenCount ?? 0;
    const totalSec = totalTime / 1000;

    stats.push({
        Provider: "Gemini",
        Alias: alias,
        Model: model,
        "TTFT (ms)": ttft ?? "N/A",
        "Total (ms)": totalTime,
        "Input Tokens": usage?.promptTokenCount ?? 0,
        "Cached Tokens": usage?.cachedContentTokenCount ?? 0,
        "Output Tokens": outputTokens,
        "Reasoning Tokens": usage?.thoughtsTokenCount ?? 0,
        "Total Tokens": usage?.totalTokenCount ?? 0,
        "Speed (tok/s)": totalSec > 0 ? Number((outputTokens / totalSec).toFixed(1)) : "N/A",
    });
}

async function main() {
    console.log("==================== ASKED QUESTION ====================");
    console.log(prompt);
    if (imageBase64) {
        console.log(`[Image Attached: Yes (${Math.round(imageBase64.length / 1024)} KB base64)]`);
    }
    console.log("========================================================\n");

    // 1. Run Groq models
    const groqModelsToRun = runAllGroq
        ? Object.entries(GROQ_MODELS)
        : [...selectedGroqAliases].map((alias) => [alias, GROQ_MODELS[alias] || alias]);

    for (const [alias, modelId] of groqModelsToRun) {
        try {
            await runGroq(alias, modelId);
        } catch (err) {
            console.error(`\n[Groq (${alias}) Error]:`, err.message);
        }
    }

    // 2. Run OpenRouter models
    const openRouterModelsToRun = runAllOpenRouter
        ? Object.entries(OPENROUTER_MODELS)
        : [...selectedOpenRouterAliases].map((alias) => [alias, OPENROUTER_MODELS[alias] || alias]);

    for (const [alias, modelConfig] of openRouterModelsToRun) {
        try {
            await runOpenRouter(alias, modelConfig);
        } catch (err) {
            console.error(`\n[OpenRouter (${alias}) Error]:`, err.message);
        }
    }

    // 3. Run Gemini models
    const geminiModelsToRun = runAllGemini
        ? Object.entries(GEMINI_MODELS)
        : [...selectedGeminiAliases].map((alias) => [alias, GEMINI_MODELS[alias] || alias]);

    for (const [alias, modelConfig] of geminiModelsToRun) {
        try {
            await runGemini(alias, modelConfig);
        } catch (err) {
            console.error(`\n[Gemini (${alias}) Error]:`, err.message);
        }
    }

    if (stats.length > 0) {
        console.log("==================== BENCHMARK SUMMARY ====================");
        console.table(stats);
    }

    logStream.end(() => {
        origStdoutWrite(`\nSaved full output to ${logFileName}\n`);
    });
}

main();
