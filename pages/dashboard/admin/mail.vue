<script setup lang="ts">
import type { FieldMap } from 'email-poster/pure'
import { DEFAULT_SCHEMAS } from 'email-poster/vue'
import { postSchemaFieldMap } from '#shared/lib/postSchema'
definePageMeta({ layout: 'dashboard', middleware: ['auth', 'superadmin'] })

/**
 * Built-in payload schemas offered by the selector: email-poster's own
 * `DEFAULT_SCHEMAS` (SMToGo / Resend-like / Email Poster · Send Email Simple
 * & Full) minus 'blank' — an empty map has no `to`/`subject`, so it can never
 * send. Each id is the preset key, so it doubles as a `postSchema` value.
 */
const POST_SCHEMAS = DEFAULT_SCHEMAS.filter((s) => s.id !== 'blank')

interface MailConfigView {
  provider: string
  smtpServer: string
  smtpPort: number
  useSsl: boolean
  useTls: boolean
  usePassword: boolean
  senderEmail: string
  senderEmailDisplay: string
  senderDomain: string
  hasPassword: boolean
  maxLenRecipientEmail: number
  maxLenSubject: number
  maxLenBody: number
  postUrl: string
  postSchema: string
  postFieldMap: string
  postSchemas: string
  hasPostAuthToken: boolean
}
const { user: authUser } = useAuth()
const { data: mailData } = await useFetch<MailConfigView | null>('/api/mail/config')

const DEFAULT_MAIL: MailConfigView = {
  provider: 'smtp',
  smtpServer: '',
  smtpPort: 587,
  useSsl: false,
  useTls: true,
  usePassword: true,
  senderEmail: '',
  senderEmailDisplay: '',
  senderDomain: '',
  hasPassword: false,
  maxLenRecipientEmail: 64,
  maxLenSubject: 255,
  maxLenBody: 50000,
  postUrl: '',
  postSchema: 'smtogo',
  postFieldMap: '',
  postSchemas: '',
  hasPostAuthToken: false,
}
const mail = ref<MailConfigView>({ ...DEFAULT_MAIL })
const mailOriginal = ref<MailConfigView>({ ...DEFAULT_MAIL })
watch(
  mailData,
  (m) => {
    const v = m ? { ...m } : { ...DEFAULT_MAIL }
    mail.value = { ...v }
    mailOriginal.value = { ...v }
  },
  { immediate: true },
)
const mailPassword = ref('')
const postAuthToken = ref('')
// Mirrored from GuardedSave so the inputs can disable themselves mid-save.
const mailSaving = ref(false)
const mailTesting = ref(false)
const testRecipient = ref(authUser.value?.email ?? '')
/**
 * Effective FieldMap for the POST webhook: the stored JSON when present, else
 * the map the legacy `postSchema` id names (same resolution as the server's
 * send path — 'powerautomate' → Send Email (Simple), otherwise smtogo).
 */
const fieldMap = computed<FieldMap>(() => {
  const raw = mail.value.postFieldMap.trim()
  if (raw) {
    try {
      return JSON.parse(raw) as FieldMap
    } catch {
      // fall through to the postSchema fallback
    }
  }
  return postSchemaFieldMap(mail.value.postSchema)
})
/**
 * Selector state: the built-in schema the effective map matches exactly, or ''
 * for a custom map nothing matches. Picking one stores that schema's resolved
 * FieldMap in `postFieldMap` (the authoritative column) and its id in
 * `postSchema`, so a later email-poster renaming its presets can never change
 * what an already-configured webhook receives.
 */
const postSchemaId = computed({
  get: () =>
    POST_SCHEMAS.find((s) => JSON.stringify(s.fields) === JSON.stringify(fieldMap.value))?.id ?? '',
  set: (id: string) => {
    const schema = POST_SCHEMAS.find((s) => s.id === id)
    if (!schema) return
    mail.value.postSchema = schema.id
    mail.value.postFieldMap = JSON.stringify(schema.fields)
  },
})
/** The downstream JSON keys of the effective map, e.g. `{ from, to, subject, html }`. */
const fieldMapShape = computed(() => '{ ' + Object.values(fieldMap.value).join(', ') + ' }')
/** The webhook payload includes a `from` key (smtogo-like) — sender email applies. */
const needsFrom = computed(() => !!fieldMap.value.from)
const mailDirty = computed(
  () =>
    JSON.stringify(mail.value) !== JSON.stringify(mailOriginal.value) ||
    mailPassword.value !== '' ||
    postAuthToken.value !== '',
)
const canTest = computed(() =>
  mail.value.provider === 'post'
    ? !!mail.value.postUrl
    : !!mail.value.smtpServer && (mail.value.hasPassword || mailPassword.value !== ''),
)
async function onSaveMail(): Promise<boolean> {
  try {
    const res = await $fetch<MailConfigView>('/api/mail/config', {
      method: 'PUT',
      body: {
        ...mail.value,
        senderPassword: mailPassword.value,
        postAuthToken: postAuthToken.value,
      },
    })
    mail.value = { ...res }
    mailOriginal.value = { ...res }
    mailPassword.value = ''
    postAuthToken.value = ''
    return true
  } catch (e) {
    toast.error(messageFromError(e, 'Save failed'))
    return false
  }
}
function discardMail() {
  mail.value = { ...mailOriginal.value }
  mailPassword.value = ''
  postAuthToken.value = ''
}
async function onSendTest() {
  if (!mail.value) return
  mailTesting.value = true
  try {
    const res = await $fetch<{ warning?: string }>('/api/mail/test', {
      method: 'POST',
      body: { to: testRecipient.value },
    })
    toast.success('Test email sent')
    if (res.warning) toast.warning(res.warning)
  } catch (e) {
    toast.error(messageFromError(e, 'Test send failed'))
  } finally {
    mailTesting.value = false
  }
}
</script>

<template>
  <div>
    <h1 class="text-xl font-semibold tracking-tight sm:text-2xl">Mail</h1>
    <div class="mt-6">
      <Card>
        <CardHeader>
          <CardTitle class="text-base">Outgoing mail</CardTitle>
          <CardDescription>
            Site-wide mail configuration. Choose SMTP (direct) or POST (webhook to a SMToGo,
            Resend-like or Email Poster / Power Automate endpoint).
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <!-- Provider selector -->
          <div class="flex gap-1 rounded-md border p-1">
            <button
              class="flex-1 rounded px-3 py-1.5 text-sm font-medium"
              :class="
                mail.provider === 'smtp'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent'
              "
              @click="mail.provider = 'smtp'"
            >
              SMTP
            </button>
            <button
              class="flex-1 rounded px-3 py-1.5 text-sm font-medium"
              :class="
                mail.provider === 'post'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent'
              "
              @click="mail.provider = 'post'"
            >
              POST webhook
            </button>
          </div>

          <!-- SMTP section -->
          <template v-if="mail.provider === 'smtp'">
            <div class="grid gap-4 sm:grid-cols-2">
              <div class="flex flex-col gap-2">
                <Label for="mail-smtp">SMTP server</Label>
                <Input
                  id="mail-smtp"
                  v-model="mail.smtpServer"
                  placeholder="smtp.example.com"
                  :disabled="mailSaving"
                />
              </div>
              <div class="flex flex-col gap-2">
                <Label for="mail-port">Port</Label>
                <Input
                  id="mail-port"
                  v-model.number="mail.smtpPort"
                  type="number"
                  placeholder="587"
                  :disabled="mailSaving"
                />
              </div>
            </div>
            <div class="flex flex-wrap gap-x-6 gap-y-2">
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="mail.useSsl"
                  type="checkbox"
                  class="size-4 rounded border"
                  :disabled="mailSaving"
                />
                SSL (implicit TLS)
              </label>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="mail.useTls"
                  type="checkbox"
                  class="size-4 rounded border"
                  :disabled="mailSaving"
                />
                STARTTLS
              </label>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="mail.usePassword"
                  type="checkbox"
                  class="size-4 rounded border"
                  :disabled="mailSaving"
                />
                Authenticate
              </label>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div class="flex flex-col gap-2">
                <Label for="mail-domain">Sender domain (Message-ID)</Label>
                <Input
                  id="mail-domain"
                  v-model="mail.senderDomain"
                  placeholder="example.com"
                  :disabled="mailSaving"
                />
              </div>
              <div class="flex flex-col gap-2">
                <Label for="mail-pass">SMTP password</Label>
                <Input
                  id="mail-pass"
                  v-model="mailPassword"
                  type="password"
                  :placeholder="mail.hasPassword ? '(unchanged)' : ''"
                  autocomplete="new-password"
                  :disabled="mailSaving || !mail.usePassword"
                />
              </div>
            </div>
          </template>

          <!-- POST webhook section -->
          <template v-if="mail.provider === 'post'">
            <div class="flex flex-col gap-2">
              <Label for="mail-post-url">Webhook URL</Label>
              <Input
                id="mail-post-url"
                v-model="mail.postUrl"
                placeholder="https://..."
                :disabled="mailSaving"
              />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="mail-post-token">Bearer token (optional)</Label>
              <Input
                id="mail-post-token"
                v-model="postAuthToken"
                type="password"
                :placeholder="mail.hasPostAuthToken ? '(unchanged)' : ''"
                autocomplete="new-password"
                :disabled="mailSaving"
              />
            </div>
            <!-- Payload schema: email-poster's built-in presets. Picking one writes the resolved
                 FieldMap to postFieldMap, so the wire shape stays pinned across preset renames. -->
            <div class="flex flex-col gap-2">
              <Label for="mail-post-schema">Payload schema</Label>
              <select
                id="mail-post-schema"
                v-model="postSchemaId"
                class="border-input dark:bg-input/30 flex h-9 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
                :disabled="mailSaving"
              >
                <option v-if="!postSchemaId" value="" disabled>Custom field map</option>
                <option v-for="schema in POST_SCHEMAS" :key="schema.id" :value="schema.id">
                  {{ schema.name }}
                </option>
              </select>
              <p class="text-muted-foreground text-xs">Webhook JSON keys: {{ fieldMapShape }}</p>
            </div>
          </template>

          <!-- Sender email (SMTP always; POST only when the field map has a `from` key). -->
          <div v-if="mail.provider === 'smtp' || needsFrom" class="grid gap-4 sm:grid-cols-2">
            <div class="flex flex-col gap-2">
              <Label for="mail-from">Sender email</Label>
              <Input
                id="mail-from"
                v-model="mail.senderEmail"
                placeholder="you@example.com"
                :disabled="mailSaving"
              />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="mail-display">Display From (optional)</Label>
              <Input
                id="mail-display"
                v-model="mail.senderEmailDisplay"
                placeholder="UNNC Freshmen Verifier Gateway"
                :disabled="mailSaving"
              />
            </div>
          </div>

          <!-- Test -->
          <div class="flex flex-wrap items-center gap-2">
            <Input
              v-model="testRecipient"
              type="email"
              class="h-9 w-56"
              placeholder="test recipient"
              :disabled="mailTesting"
            />
            <Button
              variant="outline"
              size="sm"
              :disabled="mailTesting || !canTest"
              @click="onSendTest"
            >
              {{ mailTesting ? 'Sending…' : 'Send test' }}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>

    <GuardedSave
      v-model:saving="mailSaving"
      :dirty="mailDirty"
      :on-save="onSaveMail"
      :on-discard="discardMail"
    />
  </div>
</template>
