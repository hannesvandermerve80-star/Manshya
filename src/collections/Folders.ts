import type { CollectionConfig } from 'payload'
import { staff } from './banking-access'

export const Folders: CollectionConfig = {
  slug: 'folders',
  // Staff only (Payload's default would let any signed-in customer read and write them).
  access: { read: staff, create: staff, update: staff, delete: staff },
  admin: {
    useAsTitle: 'name',
  },
  folders: true,
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
  ],
}
