export const supportTopics = ['General enquiry', 'Application help', 'Business demo', 'Insurance enquiry', 'Complaint', 'Security concern', 'FX quote'] as const
export type SupportValues = { name: string; email: string; topic: string; message: string; consent: boolean; website?: string }
export function validateSupport(data: Partial<SupportValues>) {
  const errors: Record<string, string> = {}
  if (typeof data.name !== 'string' || data.name.trim().length < 2 || data.name.length > 100) errors.name = 'Enter your name (2–100 characters).'
  if (typeof data.email !== 'string' || data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email = 'Enter a valid email address.'
  if (!supportTopics.includes(data.topic as typeof supportTopics[number])) errors.topic = 'Choose an enquiry topic.'
  if (typeof data.message !== 'string' || data.message.trim().length < 10 || data.message.length > 3000) errors.message = 'Use between 10 and 3,000 characters.'
  if (data.consent !== true) errors.consent = 'Confirm that we may store this request.'
  return errors
}
