import type { CollectionConfig } from 'payload'

/** One row per WhatsApp number that has talked to the bot. Written and read only by server code; never exposed to the public API. */
export const WhatsappSessions: CollectionConfig = {
  slug: 'whatsapp-sessions',
  admin: { hidden: true },
  access: { create: () => false, read: () => false, update: () => false, delete: () => false },
  fields: [
    { name: 'phone', type: 'text', required: true, unique: true, index: true },
    { name: 'step', type: 'text', required: true, defaultValue: 'start' },
    { name: 'data', type: 'json' },
    { name: 'user', type: 'relationship', relationTo: 'users' },
    { name: 'application', type: 'relationship', relationTo: 'applications' },
    { name: 'processedIds', type: 'json' },
    { name: 'claimTokenHash', type: 'text', index: true },
    { name: 'claimExpiresAt', type: 'date' },
    { name: 'optedOut', type: 'checkbox', defaultValue: false },
    { name: 'consentAt', type: 'date' },
    { name: 'lastMessageAt', type: 'date', index: true },
  ],
}
