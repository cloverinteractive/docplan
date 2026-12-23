import { readFileSync } from 'node:fs'

const PACKAGE_FILE = new URL('../package.json', import.meta.url)

/** The version in this package's own package.json, one folder above the compiled code. */
export function readPackageVersion(): string {
  const packageData: unknown = JSON.parse(readFileSync(PACKAGE_FILE, 'utf8'))

  const hasVersion =
    typeof packageData === 'object' && packageData !== null && 'version' in packageData

  if (!hasVersion || typeof packageData.version !== 'string') {
    throw new Error("docplan's package.json has no version.")
  }

  return packageData.version
}
