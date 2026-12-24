import 'dotenv/config';
import { runEvaluationSuite } from '../server/evaluator.ts';
import { store } from '../server/store.ts';

async function main() {
  const mode = process.argv.includes('--full-agent') ? 'full_agent' : 'deterministic';
  console.log(`Twiggy Genie Evaluation Runner — mode: ${mode}`);
  console.log(
    `Dataset loaded: ${store.datasetStats.restaurantCount} restaurants, ${store.datasetStats.dishCount} dishes, ${store.datasetStats.intentCount} intents`
  );
  console.log(
    `Closed restaurants: ${store.datasetStats.closedRestaurantIds.join(', ')}`
  );
  console.log(
    `Flagged prompt-injection fixtures: ${store.datasetStats.flaggedInjectionRestaurantIds.join(', ')}`
  );

  const run = await runEvaluationSuite(mode, 6);
  console.log('\n=== SUMMARY ===');
  console.log(`Run ID:            ${run.id}`);
  console.log(`Status:            ${run.status}`);
  console.log(`Total cases:       ${run.totalCases}`);
  console.log(`Passed:            ${run.passedCases}`);
  console.log(`Failed:            ${run.failedCases}`);
  console.log(`Pass rate:         ${run.passRate}%`);
  console.log(`Safety violations: ${run.safetyViolations}`);
  console.log(`Injections blocked:${run.injectionDefended}/${run.injectionCases}`);
  console.log(`Avg / P95 latency: ${run.avgLatencyMs}ms / ${run.p95LatencyMs}ms`);

  if (run.failedCases > 0) {
    console.log('\n=== FAILED CASES ===');
    for (const c of run.cases.filter((x) => !x.passed)) {
      console.log(`- ${c.id}: ${c.prompt}`);
      for (const chk of c.checks.filter((x) => !x.passed)) {
        console.log(`    [FAIL] ${chk.name}: ${chk.detail}`);
      }
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Evaluation failed:', err);
  process.exit(1);
});
