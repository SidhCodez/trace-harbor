/* Generated from packages/contracts/schema.json. Do not edit. */
const repositoryPattern = new RegExp("^https://github\\.com/((?!\\.{1,2}/)[A-Za-z0-9_.-]{1,100})/((?!\\.{1,2}$)[A-Za-z0-9_.-]{1,100})(?![\\s\\S])")
export function isPublicRepositoryUrl(value: string): boolean {
  return value.length <= 220 && repositoryPattern.test(value)
}
