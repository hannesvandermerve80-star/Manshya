import path from 'node:path'
import { APIError, type CollectionConfig } from 'payload'
import { noField, roleOf, isStaff, ownerOrRoles } from './banking-access'

export const ApplicationDocuments: CollectionConfig = {
  slug: 'application-documents',
  admin: { group: 'Banking applications', useAsTitle: 'filename', defaultColumns: ['filename', 'kind', 'owner', 'createdAt'] },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context.documentUpload === true,
    read: ownerOrRoles('operations', 'compliance', 'audit'),
    // Staff record whether a document checks out (and the date on a proof of address); nothing else is ever changed.
    update: ({ req }) => isStaff(req) && ['super-admin', 'operations', 'compliance'].includes(roleOf(req) ?? ''),
    delete: () => false,
  },
  upload: {
    // Set UPLOAD_DIR to a persistent volume (for example /data/uploads) on hosts with ephemeral disks.
    ...(process.env.UPLOAD_DIR ? { staticDir: path.join(process.env.UPLOAD_DIR, 'application-documents') } : {}),
    mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    modifyResponseHeaders: ({ headers }) => { headers.set('Cache-Control', 'private, no-store'); headers.set('X-Content-Type-Options', 'nosniff'); headers.set('Content-Disposition', 'attachment'); return headers },
  },
  hooks: {
    beforeValidate: [async ({ data, operation, originalDoc, req }) => {
      if (operation === 'update' && data && originalDoc) {
        if (!isStaff(req)) throw new APIError('Only staff can check documents.', 403)
        const status = data.verificationStatus
        if (!['accepted', 'rejected'].includes(String(status))) throw new APIError('Accept or reject the document.', 400)
        const note = String(data.verificationNote ?? '').trim().slice(0, 300)
        if (status === 'rejected' && note.length < 5) throw new APIError('Say why the document is rejected.', 400)
        const documentDate = typeof data.documentDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(data.documentDate) ? data.documentDate.slice(0, 10) : null
        if (status === 'accepted' && originalDoc.kind === 'address' && !documentDate) throw new APIError('Record the date on the proof of address.', 400)
        // Only these fields change; the file, kind, owner and application stay as uploaded.
        const { id: _id, createdAt: _c, updatedAt: _u, ...stored } = originalDoc as Record<string, unknown>
        return { ...stored, verificationStatus: status, verificationNote: note || null, documentDate: documentDate ?? originalDoc.documentDate ?? null, verifiedBy: req.user.id, verifiedAt: new Date().toISOString() }
      }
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
    { name: 'kind', type: 'select', required: true, options: ['identity', 'address', 'supporting', 'selfie', 'business-registration', 'ownership'], access: { update: noField } },
    { name: 'verificationStatus', type: 'select', defaultValue: 'pending', index: true, options: ['pending', 'accepted', 'rejected'], access: { create: noField }, admin: { position: 'sidebar', description: 'Staff: does the document check out (legible, matches the applicant, not altered)?' } },
    { name: 'documentDate', type: 'date', access: { create: noField }, admin: { position: 'sidebar', description: 'The date on the document. Required to accept a proof of address, which must be 3 months old or newer at approval.' } },
    { name: 'verificationNote', type: 'text', maxLength: 300, access: { create: noField } },
    { name: 'verifiedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'verifiedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  ],
}
