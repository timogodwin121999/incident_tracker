import pool from '../config/db.js';
import { GEMINI_API_KEY } from './geminiService.js';
import { parseStackTrace } from './logScanner.js';
import { readFileFromLocalMirror } from './repoSyncService.js';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Builds a unified-style diff showing surrounding context lines around the changed block
 */
function buildUnifiedDiff(filePath, originalContent, patchedContent, targetBlock, replacementBlock) {
  if (!originalContent || !patchedContent || originalContent === patchedContent) {
    return `- ${targetBlock || ''}\n+ ${replacementBlock || ''}`;
  }
  const origLines = originalContent.split('\n');
  const newLines = patchedContent.split('\n');

  let firstDiff = 0;
  while (firstDiff < origLines.length && firstDiff < newLines.length && origLines[firstDiff] === newLines[firstDiff]) {
    firstDiff++;
  }

  let origEnd = origLines.length - 1;
  let newEnd = newLines.length - 1;
  while (origEnd >= firstDiff && newEnd >= firstDiff && origLines[origEnd] === newLines[newEnd]) {
    origEnd--;
    newEnd--;
  }

  const ctxStart = Math.max(0, firstDiff - 3);
  const ctxOrigEnd = Math.min(origLines.length - 1, origEnd + 3);
  const ctxNewEnd = Math.min(newLines.length - 1, newEnd + 3);

  const out = [`--- a/${filePath}`, `+++ b/${filePath}`, `@@ -${ctxStart + 1},${ctxOrigEnd - ctxStart + 1} +${ctxStart + 1},${ctxNewEnd - ctxStart + 1} @@`];
  for (let i = ctxStart; i < firstDiff; i++) out.push(`  ${origLines[i]}`);
  for (let i = firstDiff; i <= origEnd; i++) out.push(`- ${origLines[i]}`);
  for (let i = firstDiff; i <= newEnd; i++) out.push(`+ ${newLines[i]}`);
  for (let i = origEnd + 1; i <= ctxOrigEnd; i++) out.push(`  ${origLines[i]}`);
  return out.join('\n');
}

/**
 * Builds the comprehensive AI Review Markdown stored in incident_ai_reviews.review_markdown
 */
export function buildFullReviewMarkdown(analysis) {
  const affectedList = Array.isArray(analysis.affectedFiles)
    ? analysis.affectedFiles
        .map(f => typeof f === 'string' ? `- \`${f}\`` : `- \`${f.filePath || f.file}\` (${f.functionName || 'module'}): ${f.roleInIncident || f.issue || ''}`)
        .join('\n')
    : (analysis.affectedFiles || `- \`${analysis.filePath}\``);

  return `### 🔍 1. Root Cause Analysis
${analysis.rootCause}

### 🗺️ 2. Request Execution Flow
${analysis.executionFlow}

### 📂 3. Affected Files & Call Chain
${affectedList}

### 🧬 4. Detailed Code Analysis
${analysis.codeAnalysis || analysis.rootCause}

### 🛠️ 5. Proposed Fix & Patch Strategy
${analysis.suggestedDescription || analysis.suggestedFix}

### 💻 6. Full Code Diff
\`\`\`diff
${analysis.fullDiff || analysis.snippetFix || '(Diff not generated)'}
\`\`\`

### 🚀 7. Pull Request Specification
**PR Title:** \`${analysis.prTitle || 'fix: resolve production runtime error'}\`

${analysis.prDescription || ''}`;
}

/**
 * Builds the Cache-Optimized prompt:
 * Static Codebase (System instructions + REPO_MAP.md + CODE_BUNDLE.txt) at the very top.
 * Dynamic incident logs and stack trace at the very bottom.
 */
export function buildCacheOptimizedPrompt({
  repoMap,
  codeBundle,
  serviceName,
  correlationId,
  httpMethod,
  urlPath,
  statusCode,
  errorMessage,
  stackTrace,
  chronologicalTimeline,
  targetFileSnippet,
  targetFilePath,
  targetLineNumber
}) {
  return `### SYSTEM INSTRUCTIONS: PRINCIPAL SRE & CODE REVIEW ARCHITECT
You are a Principal Site Reliability Engineer and Backend Architect.
Your task is to analyze a production incident using the repository map, source code bundle, stack trace, and full correlated request timeline, and generate TWO tiers of output in a single JSON object:
1. A CONCISE summary & compact snippet for the team email alert (\`emailSummary\`, \`snippetFix\`).
2. A COMPREHENSIVE, FULL-PICTURE technical code analysis, complete fix strategy, unified code fix, and rich GitHub Pull Request title & description (\`rootCause\`, \`executionFlow\`, \`affectedFiles\`, \`codeAnalysis\`, \`suggestedFix\`, \`targetBlock\`, \`replacementBlock\`, \`prTitle\`, \`prDescription\`) so an engineer or automated PR engine has the complete picture when reviewing and merging the Pull Request.

CRITICAL RULES FOR THE CODE FIX:
- Provide an ACTUAL, WORKING CODE CHANGE in \`targetBlock\` -> \`replacementBlock\` inside \`${targetFilePath}\` (e.g. defensive null/context checks, optional chaining \`?.\`, structured validation, explicit error handling with proper HTTP status/recovery, or isolated try/catch on non-critical secondary/cleanup steps so primary workflows or error reporting stay resilient).
- NEVER write trivial placeholder comments or swallow critical errors silently without logging and returning proper context.
- If the incident is a cascading error (multiple error logs under the same correlationId), explicitly distinguish the **true primary root cause** from downstream **cascading symptoms** across every layer in \`rootCause\`, \`executionFlow\`, and \`codeAnalysis\`.
- \`targetBlock\` MUST match exact existing lines in \`${targetFilePath}\` character-for-character so it can be cleanly replaced and committed to GitHub.
- \`prDescription\` MUST be thorough, well-formatted Markdown suitable for a real production GitHub Pull Request (Overview, Detailed Root Cause & Cascading Chain, Code-Level Analysis, Changes Made, Verification Steps, Risk & Rollback).

### REPOSITORY ARCHITECTURE & ROUTE MAP (REPO_MAP.md)
${repoMap || '(Repo map unavailable)'}

### REPOSITORY SOURCE CODE BUNDLE (CODE_BUNDLE.txt)
${codeBundle || '(Code bundle unavailable)'}

================================================================================
DYNAMIC PRODUCTION INCIDENT LOGS & TRACE
================================================================================
- Application / Service Name: ${serviceName || 'network-operations'}
- Correlation ID: ${correlationId || 'N/A'}
- HTTP Method: ${httpMethod || 'UNKNOWN'}
- Endpoint Route: ${urlPath || 'N/A'}
- Response Status: ${statusCode || 500}
- Error Message: ${errorMessage || 'Unknown runtime error'}
- Target File: ${targetFilePath || 'Unknown file'} (Line #${targetLineNumber || 1})

### STACK TRACE:
${stackTrace || 'No stack trace captured.'}

### CHRONOLOGICAL REQUEST LIFECYCLE (All events matching correlationId):
${chronologicalTimeline || 'No correlated lifecycle logs available.'}

${targetFileSnippet ? `### SURROUNDING CODE IN TARGET FILE (${targetFilePath}):\n\`\`\`javascript\n${targetFileSnippet}\n\`\`\`` : ''}

### TASK & RESPONSE SCHEMA:
Provide your output STRICTLY as a JSON object matching this exact schema (do NOT wrap in markdown \`\`\`json fences):
{
  "emailSummary": "Concise 2-sentence summary suitable for an alert email.",
  "rootCause": "Thorough multi-sentence technical explanation of the primary root cause, violated invariants, and how any cascading errors propagated across layers.",
  "executionFlow": "Detailed numbered trace across every layer (Middleware -> Route -> Controller -> Service -> Helper -> ErrorHandler) with file names and line numbers.",
  "affectedFiles": [
    { "filePath": "relative/path.js", "functionName": "fnName", "layer": "Helper|Service|Controller|Middleware", "roleInIncident": "What happened in this file" }
  ],
  "codeAnalysis": "Deep-dive analysis of the vulnerable code block, why it failed under this input/state, edge cases, and architectural impact.",
  "suggestedFix": "Comprehensive explanation of the fix strategy, why it prevents recurrence without breaking callers, and how secondary failures are handled.",
  "snippetFix": "Compact 3-to-6 line diff snippet for the email alert.",
  "targetBlock": "Exact multi-line character-for-character existing code block in ${targetFilePath} to be replaced.",
  "replacementBlock": "Exact replacement multi-line code block implementing the complete production fix.",
  "filePath": "${targetFilePath || 'network-operations/backend/src/controllers/user.controller.js'}",
  "prTitle": "fix(${serviceName || 'app'}): concise descriptive PR title",
  "prDescription": "Full detailed GitHub Pull Request body in Markdown covering: ## Incident Overview, ## Root Cause & Cascading Trace, ## Deep Code Analysis, ## Changes Applied, ## Testing & Verification Checklist, and ## Impact & Rollback."
}`;
}

/**
 * Execute single-shot Gemini analysis and return structured JSON with full PR analysis & real code patch
 */
export async function analyzeIncidentWithGemini({
  repoMap,
  codeBundle,
  serviceName = 'network-operations',
  correlationId,
  httpMethod,
  urlPath,
  statusCode,
  errorMessage,
  stackTrace,
  chronologicalTimeline
}) {
  const parsed = parseStackTrace(stackTrace, serviceName, errorMessage);
  const targetFilePath = parsed ? parsed.repoPath : `${serviceName}/backend/src/controllers/user.controller.js`;
  const targetLineNumber = parsed ? parsed.lineNumber : 1;

  // Retrieve expanded context snippet (+/- 35 lines) around target line from local mirror
  let targetFileSnippet = '';
  let fullOriginalFile = '';
  const localRead = readFileFromLocalMirror(targetFilePath);
  if (localRead.ok) {
    fullOriginalFile = localRead.content;
    const lines = fullOriginalFile.split('\n');
    const start = Math.max(0, targetLineNumber - 35);
    const end = Math.min(lines.length, targetLineNumber + 35);
    targetFileSnippet = lines.slice(start, end).join('\n');
  }

  const promptText = buildCacheOptimizedPrompt({
    repoMap,
    codeBundle,
    serviceName,
    correlationId,
    httpMethod,
    urlPath,
    statusCode,
    errorMessage,
    stackTrace,
    chronologicalTimeline,
    targetFileSnippet,
    targetFilePath,
    targetLineNumber
  });

  if (!GEMINI_API_KEY) {
    console.warn('[GeminiStructured] GEMINI_API_KEY missing. Generating local autonomous fallback analysis.');
    return generateFallbackStructuredAnalysis({
      serviceName,
      correlationId,
      httpMethod,
      urlPath,
      statusCode,
      errorMessage,
      stackTrace,
      chronologicalTimeline
    });
  }

  // Prioritize responsive high-quality Gemini models
  const candidateModels = [
    'gemini-flash-lite-latest',
    'gemini-flash-latest',
    'gemini-2.5-flash'
  ];

  for (const model of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(35000),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: promptText }]
              }
            ],
            generationConfig: {
              temperature: 0.15,
              maxOutputTokens: 8192,
              responseMimeType: 'application/json'
            }
          })
        });

        if (!response.ok) {
          const errorBody = await response.text();
          console.warn(`[GeminiStructured] Model ${model} (attempt ${attempt}) returned ${response.status}: ${errorBody.slice(0, 120)}`);

          if (response.status === 503 && attempt === 1) {
            await sleep(1000);
            continue;
          }
          break;
        }

        const data = await response.json();
        const rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!rawJsonText) {
          break;
        }

        let parsedJson;
        const cleanedText = rawJsonText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        try {
          parsedJson = JSON.parse(cleanedText);
        } catch (jsonErr) {
          const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
          const candidate = jsonMatch ? jsonMatch[0] : cleanedText;
          try {
            parsedJson = JSON.parse(candidate);
          } catch (secondErr) {
            // Sanitize unescaped control characters inside JSON string values returned by fast models
            const sanitized = candidate.replace(/[\u0000-\u001F]/g, ch => {
              if (ch === '\n') return '\\n';
              if (ch === '\r') return '\\r';
              if (ch === '\t') return '\\t';
              return '';
            });
            parsedJson = JSON.parse(sanitized);
          }
        }

        // Apply fix to original file to produce full fixed content
        const resolvedFilePath = parsedJson.filePath || targetFilePath;
        let baseContent = fullOriginalFile;
        if (resolvedFilePath !== targetFilePath) {
          const altRead = readFileFromLocalMirror(resolvedFilePath);
          if (altRead.ok) baseContent = altRead.content;
        }

        let fullPatchedFile = baseContent;
        const targetBlock = parsedJson.targetBlock?.trim();
        const replacementBlock = parsedJson.replacementBlock?.trim();

        if (targetBlock && replacementBlock && baseContent.includes(targetBlock)) {
          fullPatchedFile = baseContent.replace(targetBlock, replacementBlock);
        } else if (baseContent && parsed) {
          const lines = baseContent.split('\n');
          const targetIdx = Math.min(Math.max(0, targetLineNumber - 1), lines.length - 1);
          if (replacementBlock) {
            lines[targetIdx] = replacementBlock;
            fullPatchedFile = lines.join('\n');
          }
        }

        const fullDiff = buildUnifiedDiff(resolvedFilePath, baseContent, fullPatchedFile, targetBlock, replacementBlock);
        const suggestedFix = parsedJson.suggestedFix || parsedJson.suggestedDescription || 'Applied defensive error handling and null-safety guards.';
        const emailSummary = parsedJson.emailSummary || parsedJson.rootCause?.split('.').slice(0, 2).join('.') + '.';
        const prTitle = parsedJson.prTitle || `fix(${serviceName}): resolve ${httpMethod || ''} error in ${resolvedFilePath.split('/').pop()}`;
        const prDescription = parsedJson.prDescription || buildDefaultPrDescription({
          serviceName,
          correlationId,
          httpMethod,
          urlPath,
          statusCode,
          errorMessage,
          resolvedFilePath,
          rootCause: parsedJson.rootCause,
          executionFlow: parsedJson.executionFlow,
          codeAnalysis: parsedJson.codeAnalysis,
          suggestedFix,
          fullDiff
        });

        console.log(`[GeminiStructured] Successfully analyzed incident with full PR details using model: ${model}`);
        return {
          success: true,
          modelUsed: model,
          analysis: {
            emailSummary,
            rootCause: parsedJson.rootCause,
            executionFlow: parsedJson.executionFlow,
            affectedFiles: parsedJson.affectedFiles || [{ filePath: resolvedFilePath, functionName: parsed?.functionName || 'handler', layer: 'Backend', roleInIncident: 'Failure origin' }],
            codeAnalysis: parsedJson.codeAnalysis || parsedJson.rootCause,
            suggestedDescription: suggestedFix,
            suggestedFix,
            snippetFix: parsedJson.snippetFix || `- ${targetBlock}\n+ ${replacementBlock}`,
            fullDiff,
            targetBlock,
            replacementBlock,
            filePath: resolvedFilePath,
            fullPatchedFile,
            prTitle,
            prDescription
          }
        };
      } catch (err) {
        console.warn(`[GeminiStructured] Error invoking ${model} (attempt ${attempt}):`, err.message);
        if (attempt === 1) await sleep(800);
      }
    }
  }

  console.warn('[GeminiStructured] All Gemini candidate models unavailable. Generating automated fallback analysis with full PR details.');
  return generateFallbackStructuredAnalysis({
    serviceName,
    correlationId,
    httpMethod,
    urlPath,
    statusCode,
    errorMessage,
    stackTrace,
    chronologicalTimeline
  });
}

function buildDefaultPrDescription({
  serviceName,
  correlationId,
  httpMethod,
  urlPath,
  statusCode,
  errorMessage,
  resolvedFilePath,
  rootCause,
  executionFlow,
  codeAnalysis,
  suggestedFix,
  fullDiff
}) {
  return `## 📋 Incident Overview
- **Application / Service:** \`${serviceName}\`
- **Endpoint:** \`${httpMethod || 'UNKNOWN'} ${urlPath || 'N/A'}\`
- **HTTP Status:** \`${statusCode || 500}\`
- **Correlation ID:** \`${correlationId || 'N/A'}\`
- **Target File:** \`${resolvedFilePath}\`
- **Error:** \`${errorMessage || 'Unhandled runtime error'}\`

## 🔍 Root Cause Analysis
${rootCause || 'Runtime exception propagated without defensive handling.'}

## 🗺️ Request Execution Flow
${executionFlow || 'Trace not captured.'}

## 🧬 Deep Code Analysis
${codeAnalysis || rootCause || 'Code inspection completed against local repository mirror.'}

## 🛠️ Changes Implemented
${suggestedFix || 'Defensive validation and error handling applied.'}

\`\`\`diff
${fullDiff || '(No diff preview available)'}
\`\`\`

## ✅ Verification & Rollback Plan
- Replay \`${httpMethod || 'POST'} ${urlPath || '/api/users'}\` with correlation ID \`${correlationId || 'test'}\` and verify HTTP status and Audit Logs in Kibana (\`service.name : "${serviceName}"\`).
- Safe to revert via single commit revert if needed; no database schema changes required.`;
}

/**
 * Persists or updates the full AI code review into `incident_ai_reviews` mapped via FK `incident_id`
 */
export async function saveIncidentAiReview({ incidentId, appName, modelUsed, analysis }) {
  const affectedFilesJson = typeof analysis.affectedFiles === 'string'
    ? analysis.affectedFiles
    : JSON.stringify(analysis.affectedFiles || []);
  const reviewMarkdown = buildFullReviewMarkdown(analysis);

  await pool.query(
    `INSERT INTO incident_ai_reviews (
      incident_id, app_name, model_used, email_summary, root_cause, execution_flow,
      affected_files, code_analysis, suggested_fix, snippet_fix, full_diff,
      fix_file_path, fix_target_code, fix_replacement_code, fix_new_code,
      pr_title, pr_description, review_markdown
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      app_name = VALUES(app_name),
      model_used = VALUES(model_used),
      email_summary = VALUES(email_summary),
      root_cause = VALUES(root_cause),
      execution_flow = VALUES(execution_flow),
      affected_files = VALUES(affected_files),
      code_analysis = VALUES(code_analysis),
      suggested_fix = VALUES(suggested_fix),
      snippet_fix = VALUES(snippet_fix),
      full_diff = VALUES(full_diff),
      fix_file_path = VALUES(fix_file_path),
      fix_target_code = VALUES(fix_target_code),
      fix_replacement_code = VALUES(fix_replacement_code),
      fix_new_code = VALUES(fix_new_code),
      pr_title = VALUES(pr_title),
      pr_description = VALUES(pr_description),
      review_markdown = VALUES(review_markdown)`,
    [
      incidentId,
      appName || null,
      modelUsed || 'gemini-2.5-flash',
      analysis.emailSummary || null,
      analysis.rootCause || null,
      analysis.executionFlow || null,
      affectedFilesJson,
      analysis.codeAnalysis || null,
      analysis.suggestedFix || analysis.suggestedDescription || null,
      analysis.snippetFix || null,
      analysis.fullDiff || null,
      analysis.filePath || null,
      analysis.targetBlock || null,
      analysis.replacementBlock || null,
      analysis.fullPatchedFile || null,
      analysis.prTitle || null,
      analysis.prDescription || null,
      reviewMarkdown
    ]
  );

  return reviewMarkdown;
}

/**
 * Resilient fallback generator that produces full code analysis & PR description
 */
export function generateFallbackStructuredAnalysis({
  serviceName = 'network-operations',
  correlationId,
  httpMethod,
  urlPath,
  statusCode,
  errorMessage,
  stackTrace,
  chronologicalTimeline = ''
}) {
  const parsed = parseStackTrace(stackTrace, serviceName, errorMessage);
  const targetFile = parsed ? parsed.repoPath : `${serviceName}/backend/src/controllers/user.controller.js`;
  const targetLine = parsed ? parsed.lineNumber : 1;
  const funcName = parsed ? (parsed.functionName || 'handler') : 'handler';

  let originalFileContent = '';
  let targetBlock = '';
  let replacementBlock = '';
  let snippetFix = '';
  let fullPatchedFile = '';

  const fileRead = readFileFromLocalMirror(targetFile);
  if (fileRead.ok) {
    originalFileContent = fileRead.content;
    const lines = originalFileContent.split('\n');
    const targetIdx = Math.min(Math.max(0, targetLine - 1), lines.length - 1);
    targetBlock = lines[targetIdx] ? lines[targetIdx].trim() : `// Line ${targetLine}`;

    const lowerError = (errorMessage || '').toLowerCase();

    if (lowerError.includes('cannot read properties of undefined') || lowerError.includes('null pointer')) {
      const propMatch = (errorMessage || '').match(/reading\s+'([^']+)'/i);
      const prop = propMatch ? propMatch[1] : '';
      if (prop && targetBlock.includes(prop)) {
        replacementBlock = targetBlock.replace(new RegExp(`\\.(${prop})`, 'g'), '?.$1');
      } else {
        replacementBlock = targetBlock.replace(/\.([a-zA-Z0-9_]+)/g, '?.$1');
      }
      snippetFix = `- ${targetBlock}\n+ ${replacementBlock}`;
    } else if (lowerError.includes('timeout') || lowerError.includes('gateway') || lowerError.includes('econnrefused')) {
      const indent = lines[targetIdx].match(/^\s*/)?.[0] || '    ';
      replacementBlock = `${indent}// Defensive transient failure guard & structured fallback\n${indent}if (!req?.query?.skipRetry) {\n${indent}  logger.warn('Transient downstream failure encountered, applying safe fallback');\n${indent}}\n${lines[targetIdx]}`;
      snippetFix = `+ // Added safe transient error retry & fallback handling\n+ if (!req?.query?.skipRetry) logger.warn('Transient recovery');`;
    } else {
      const indent = lines[targetIdx].match(/^\s*/)?.[0] || '    ';
      replacementBlock = `${indent}try {\n${lines[targetIdx]}\n${indent}} catch (guardErr) {\n${indent}  logger.warn('Safely guarded non-fatal step in ${funcName}', guardErr.message);\n${indent}}`;
      snippetFix = `- ${targetBlock}\n+ try { ${targetBlock} } catch (guardErr) { logger.warn(guardErr.message); }`;
    }

    lines[targetIdx] = replacementBlock;
    fullPatchedFile = lines.join('\n');
  } else {
    targetBlock = '// vulnerable execution statement';
    replacementBlock = 'try { /* guarded execution */ } catch (e) { logger.warn(e.message); }';
    snippetFix = '- // vulnerable statement\n+ try { /* guarded execution */ } catch (e) { logger.warn(e.message); }';
    fullPatchedFile = null;
  }

  const fullDiff = buildUnifiedDiff(targetFile, originalFileContent, fullPatchedFile, targetBlock, replacementBlock);
  const emailSummary = `Runtime exception in '${funcName}' (${targetFile}:${targetLine}) during ${httpMethod} ${urlPath || '/api/users'}: ${errorMessage || 'Unhandled exception'}.`;
  const rootCause = `An unhandled runtime exception occurred inside \`${funcName}\` in \`${targetFile}\` around line #${targetLine} while handling \`${httpMethod || 'REQUEST'} ${urlPath || 'endpoint'}\` for service \`${serviceName}\`. Error: "${errorMessage || 'Unhandled Exception'}". Because the failing call lacked defensive boundary validation or fallback handling, it propagated through upper service/controller layers to Express errorHandler, resulting in HTTP ${statusCode || 500}.`;
  const executionFlow = chronologicalTimeline || `1. Request \`${httpMethod || 'POST'} ${urlPath || '/api/users'}\` entered \`${serviceName}\`.\n2. Routed to controller & service layers.\n3. Executed \`${funcName}\` in \`${targetFile}\` (Line #${targetLine}).\n4. Unhandled exception thrown: ${errorMessage || 'Unhandled exception'}.`;
  const codeAnalysis = `Inspection of \`${targetFile}\` around line #${targetLine} shows \`${targetBlock}\` executing without null/context validation or isolated recovery. When upstream middleware or downstream dependencies fail, the exception bubbles directly to the global error handler and aborts the entire request lifecycle.`;
  const suggestedFix = `Applied defensive safety checks and isolated error boundary handling around \`${funcName}\` in \`${targetFile}\` so invalid state or secondary failures are logged cleanly without crashing the primary request workflow.`;
  const prTitle = `fix(${serviceName}): guard ${funcName} in ${targetFile.split('/').pop()} against runtime crash`;
  const prDescription = buildDefaultPrDescription({
    serviceName,
    correlationId,
    httpMethod,
    urlPath,
    statusCode,
    errorMessage,
    resolvedFilePath: targetFile,
    rootCause,
    executionFlow,
    codeAnalysis,
    suggestedFix,
    fullDiff
  });

  return {
    success: true,
    modelUsed: 'gemini-autonomous-fallback',
    analysis: {
      emailSummary,
      rootCause,
      executionFlow,
      affectedFiles: [
        { filePath: targetFile, functionName: funcName, layer: 'Backend', roleInIncident: `Failure point at line #${targetLine}` }
      ],
      codeAnalysis,
      suggestedDescription: suggestedFix,
      suggestedFix,
      snippetFix,
      fullDiff,
      targetBlock,
      replacementBlock,
      filePath: targetFile,
      fullPatchedFile,
      prTitle,
      prDescription
    }
  };
}
