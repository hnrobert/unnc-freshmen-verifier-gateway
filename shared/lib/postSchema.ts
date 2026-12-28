import { PRESETS, PRESET_ALIASES, type FieldMap, type PresetName } from 'email-poster/pure'

/**
 * POST-webhook payload schemas — the single source of truth for which
 * email-poster FieldMap a stored `post_schema` id names. Used by BOTH the
 * admin Mail page (schema selector) and the server (PUT validation + send-time
 * resolution), so the selector and the sender can never disagree. Pure
 * functions over the browser-safe `email-poster/pure` entry only — safe to
 * import from Nitro, which cannot compile the package's `./vue` entry.
 */

const PRESET_NAMES = Object.keys(PRESETS) as PresetName[]

/**
 * `post_schema` ids that predate the presets. 'powerautomate' was the original
 * discriminator for the "Custom Example" shape; email-poster 0.3.10 renamed
 * that preset to `email_poster_send_email_simple` (identical map) and dropped
 * the bare `custom_example` key, so the legacy id has to be mapped here.
 */
const LEGACY_POST_SCHEMA_PRESET = new Map<string, PresetName>([
  ['powerautomate', 'email_poster_send_email_simple'],
])

/**
 * Canonical preset for a stored id: legacy discriminator → deprecated alias
 * (`PRESET_ALIASES`) → preset. null for unknown ids and `none` (an empty map
 * has no `to`/`subject`, so it can never be a webhook format on its own).
 */
function resolvePreset(id: string): PresetName | null {
  const legacy = LEGACY_POST_SCHEMA_PRESET.get(id)
  if (legacy) return legacy
  const canonical = PRESET_ALIASES[id] ?? id
  if (canonical === 'none' || !PRESET_NAMES.includes(canonical as PresetName)) return null
  return canonical as PresetName
}

/** True when `id` is a storable post schema: a built-in preset, one of its aliases, or a legacy discriminator. */
export function isPostSchemaId(id: string): boolean {
  return resolvePreset(id) !== null
}

/**
 * The FieldMap a post-schema id names. Unknown ids resolve to `smtogo`,
 * email-poster's own default preset.
 */
export function postSchemaFieldMap(id: string): FieldMap {
  return PRESETS[resolvePreset(id) ?? 'smtogo']
}
