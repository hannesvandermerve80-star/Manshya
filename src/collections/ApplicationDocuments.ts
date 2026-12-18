import path from 'node:path'
import { APIError, type CollectionConfig } from 'payload'
import { noField, ownerOrStaff } from './banking-access'

export const ApplicationDocuments: CollectionConfig = {
  slug: 'application-documents',
  admin: { group: 'Banking applications', useAsTitle: 'filename', defaultColumns: ['filename', 'kind', 'owner', 'createdAt'] },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context.documentUpload === true,
    read: ownerOrStaff,
    update: () => false,
    delete: () => false,
  },
  upload: {
    // Set UPLOAD_DIR to a persistent volume (for example /data/uploads) on hosts with ephemeral disks.
    ...(process.env.UPLOAD_DIR ? { staticDir: path.join(process.env.UPLOAD_DIR, 'application-documents') } : {}),
    mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    modifyResponseHeaders: ({ headers }) => { headers.set('Cache-Control', 'private, no-store'); headers.set('X-Content-Type-Options', 'nosniff'); headers.set('Content-Disposition', 'attachment'); return headers },
  },
  hooks: {
    beforeValidate: [async ({ data, operation, req }) => {
      if (operation !== 'create' || !data) return data
      if (req.user?.collection !== 'users') throw new APIError('Sign in to upload documents.', 403)
      const file = req.file
      if (!file || file.size <= 0 || file.size > 5 * 1024 * 1024) throw new APIError('Choose a file up to 5 MB.', 400)
      const bytes = file.data
      const valid = (file.mimetype === 'application/pdf' && bytes.subarray(0, 5).toString() === '%PDF-') ||
        (file.mimetype === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
        (file.mimetype === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
      if (!valid) throw new APIError('The file contents must match a PDF, JPG, or PNG file.', 400)
      const application = await req.payload.findByID({ collection: 'applications', id: data.application, overrideAccess: false, user: req.user, req, depth: 0 })
      const owner = typeof application.owner === 'object' ? application.owner.id : application.owner
      if (String(owner) !== String(req.user.id) || !['draft', 'needs-information'].includes(application.status || '')) throw new APIError('Documents can only be added to your own draft or returned application.', 403)
      const count = await req.payload.count({ collection: 'application-documents', overrideAccess: false, user: req.user, req, where: { application: { equals: application.id } } })
      if (count.totalDocs >= 10) throw new APIError('A maximum of 10 documents is allowed per application.', 400)
      data.owner = req.user.id
      return data
    }],
  },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'application', type: 'relationship', relationTo: 'applications', required: true, index: true, access: { update: noField } },
    { name: 'kind', type: 'select', required: true, options: ['identity', 'address', 'supporting', 'selfie', 'business-registration', 'ownership'] },
  ],
}
