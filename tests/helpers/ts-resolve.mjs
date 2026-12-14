// Lets plain Node (type stripping) load the app's TypeScript modules, which import siblings without a file extension
// (the Next.js bundler convention): a relative import that does not resolve is retried with ".ts".
import { register } from 'node:module'
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context) }
  catch (e) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.[cm]?[jt]s$/.test(specifier)) return next(specifier + '.ts', context)
    throw e
  }
}`))
