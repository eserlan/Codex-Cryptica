/**
 * Whether critters has anything to work on. Prerendered redirects are
 * stubs such as `<script>location.href="/vs/kanka-alternative";</script>`
 * with no `<head>` and no stylesheet, so there is no CSS to inline and
 * critters throws "Cannot read properties of undefined (reading 'setAttribute')".
 */
export function isCriticalCssCandidate(html) {
  return /<head[\s>]/i.test(html);
}
