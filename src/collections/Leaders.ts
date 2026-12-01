import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'
import { positionOptions } from '../lib/positions'

/**
 * Board directors and executives shown on /leadership. Nothing is shown until "Show on website" is ticked,
 * so only verified, approved people and biographies are ever published.
 */
export const Leaders: CollectionConfig = {
  slug: 'leaders',
  labels: { singular: 'Leader', plural: 'Board and executive team' },
  admin: { group: 'Website', useAsTitle: 'name', defaultColumns: ['name', 'role', 'team', 'published', 'order'] },
  access: {
    read: ({ req }) => (req.user?.collection === 'admins' ? true : { published: { equals: true } }),
    create: hasRole('operations'), update: hasRole('operations'), delete: hasRole('operations'),
  },
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 120 },
    { name: 'role', type: 'text', required: true, maxLength: 120, admin: { description: 'For example: Board Chairperson, Independent Non-Executive Director, Chief Financial Officer.' } },
    { name: 'slot', type: 'select', options: positionOptions, admin: { description: 'The position this person fills. That card on the website changes from "To be confirmed" to this person. Leave empty to add an extra card at the end.' } },
    { name: 'team', type: 'select', required: true, defaultValue: 'board', options: [{ label: 'Board of Directors', value: 'board' }, { label: 'Executive Management', value: 'executive' }] },
    { name: 'category', type: 'select', defaultValue: 'non-executive', options: [{ label: 'Chair or Deputy Chair', value: 'leadership' }, { label: 'Executive director', value: 'executive' }, { label: 'Non-executive director', value: 'non-executive' }, { label: 'Independent director', value: 'independent' }], admin: { condition: (_, s) => s?.team === 'board', description: 'Used for the filter buttons on the Board section.' } },
    { name: 'photo', type: 'upload', relationTo: 'media' },
    { name: 'summary', type: 'textarea', required: true, maxLength: 400, admin: { description: 'Two or three sentences shown on the card.' } },
    { name: 'biography', type: 'textarea', maxLength: 4000, admin: { description: 'Full approved biography. Only publish verified qualifications and history.' } },
    { name: 'qualifications', type: 'text', maxLength: 300 },
    { name: 'experience', type: 'text', maxLength: 300 },
    { name: 'expertise', type: 'array', maxRows: 6, fields: [{ name: 'area', type: 'text', required: true, maxLength: 60 }] },
    { name: 'linkedin', type: 'text', maxLength: 300, validate: (v: string | null | undefined) => !v || /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(v) || 'Enter a LinkedIn address starting with https://' },
    { name: 'order', type: 'number', defaultValue: 100, admin: { position: 'sidebar', description: 'Lowest number appears first.' } },
    { name: 'published', type: 'checkbox', defaultValue: false, admin: { position: 'sidebar', description: 'Show on the website.' } },
  ],
}
