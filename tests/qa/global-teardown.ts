import { teardownE2eEnv } from './prepare-e2e-env'

export default async function globalTeardown() {
  teardownE2eEnv()
}
