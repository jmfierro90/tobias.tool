#!/usr/bin/env node
import { Command } from 'commander';
import {
  doctor,
  initializeShowcaseGuide,
  runPipeline,
  validateShowcaseGuide,
} from '../../../packages/core/src/index.js';

const program = new Command()
  .name('tobias')
  .description('AI-directed product showcase generator')
  .version('0.1.0');
program
  .command('init')
  .description('Install the tobIAs showcase guide and agent skill in a repository')
  .option('--repo <path>', 'repository to initialize', '.')
  .action(async ({ repo }) => {
    const result = await initializeShowcaseGuide(repo);
    console.log(`Guía de tobIAs inicializada en ${result.root}`);
    for (const file of result.created) console.log(`+ ${file}`);
    for (const file of result.preserved) console.log(`= ${file} (conservado)`);
    console.log('Pedile al agente del proyecto que use la skill tobias-showcase.');
    console.log('Después ejecutá: tobias guide validate');
  });
const guide = program.command('guide').description('Manage the repository showcase guide');
guide
  .command('validate')
  .description('Validate .tobias/showcase.json')
  .option('--repo <path>', 'repository containing the guide', '.')
  .action(async ({ repo }) => {
    const result = await validateShowcaseGuide(repo);
    console.log(`✓ Guía válida: ${result.guide.highlights.length} highlight(s) en ${result.root}`);
  });
program
  .command('doctor')
  .description('Validate the local environment')
  .action(async () => {
    const report = await doctor();
    for (const check of report)
      console.log(`${check.ok ? '✓' : '✗'} ${check.name}: ${check.detail}`);
    if (report.some((item) => !item.ok && item.required)) process.exitCode = 1;
  });
program
  .command('generate')
  .requiredOption('--url <url>', 'running application URL')
  .requiredOption('--repo <path>', 'authorized local repository root')
  .option('--output <path>', 'artifact directory', './output')
  .option('--provider <provider>', 'chatgpt, mock, openrouter, openai, anthropic or google', 'mock')
  .option('--model <model>', 'provider model', process.env.TOBIAS_MODEL ?? 'gpt-5-mini')
  .option('--duration <seconds>', 'optional target trailer duration; defaults to automatic')
  .option('--auto-approve', 'execute the generated storyboard')
  .action(async (options) => {
    const result = await runPipeline(
      {
        url: options.url,
        repo: options.repo,
        output: options.output,
        provider: options.provider,
        model: options.model,
        ...(options.duration ? { targetDurationSeconds: Number(options.duration) } : {}),
        autoApprove: Boolean(options.autoApprove),
      },
      (event) => console.log(`[${event.stage}] ${event.message}`),
    );
    console.log(`Run ${result.status}. Artifacts: ${result.outputDirectory}`);
    // Awaiting explicit approval is an intentional checkpoint; failures throw below.
  });
program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
