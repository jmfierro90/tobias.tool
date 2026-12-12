#!/usr/bin/env node
import { Command } from 'commander';
import { doctor, runPipeline } from '../../../packages/core/src/index.js';

const program = new Command().name('tobias').description('AI-directed product showcase generator').version('0.1.0');
program.command('doctor').description('Validate the local environment').action(async () => {
  const report = await doctor();
  for (const check of report) console.log(`${check.ok ? '✓' : '✗'} ${check.name}: ${check.detail}`);
  if (report.some((item) => !item.ok && item.required)) process.exitCode = 1;
});
program.command('generate')
  .requiredOption('--url <url>', 'running application URL')
  .requiredOption('--repo <path>', 'authorized local repository root')
  .option('--output <path>', 'artifact directory', './output')
  .option('--provider <provider>', 'chatgpt, mock, openrouter, openai, anthropic or google', 'mock')
  .option('--model <model>', 'provider model', process.env.TOBIAS_MODEL ?? 'gpt-5-mini')
  .option('--duration <seconds>', 'target trailer duration', '30')
  .option('--auto-approve', 'execute the generated storyboard')
  .action(async (options) => {
    const result = await runPipeline({
      url: options.url, repo: options.repo, output: options.output,
      provider: options.provider, model: options.model, targetDurationSeconds: Number(options.duration),
      autoApprove: Boolean(options.autoApprove),
    }, (event) => console.log(`[${event.stage}] ${event.message}`));
    console.log(`Run ${result.status}. Artifacts: ${result.outputDirectory}`);
    // Awaiting explicit approval is an intentional checkpoint; failures throw below.
  });
program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
