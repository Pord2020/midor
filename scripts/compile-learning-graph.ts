/**
 * Compile prerequisite DAG for Universe 3D / paths.
 * Usage: npx tsx scripts/compile-learning-graph.ts [--area "IA y Agentes"]
 */
import { compileLearningGraph } from '../lib/learning/prereqs'

async function main() {
  const args = process.argv.slice(2)
  let area: string | undefined
  if (args.includes('--area')) {
    area = args[args.indexOf('--area') + 1]
  }
  console.log('Compiling learning graph…', area ? `area=${area}` : 'all areas')
  const result = await compileLearningGraph({ area, limit: 200 })
  console.log(JSON.stringify(result, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
