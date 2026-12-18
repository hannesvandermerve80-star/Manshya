import path from 'node:path'
import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

import { createFolderField, createTagField } from 'payload'

export const Media: CollectionConfig = {
  slug: 'media',
  admin: { group: 'Administration' },
  // Site images: anyone may view; only operations and HR (and super admins) upload, change or delete them. Payload's
  // default would let any signed-in customer do so.
  access: {
    read: () => true,
    create: hasRole('operations', 'hr'),
    update: hasRole('operations', 'hr'),
    delete: hasRole('operations', 'hr'),
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
    createFolderField({ relationTo: 'folders' }),
    createTagField({ relationTo: 'tags' }),
  ],
  upload: process.env.UPLOAD_DIR ? { staticDir: path.join(process.env.UPLOAD_DIR, 'media') } : true,
}
