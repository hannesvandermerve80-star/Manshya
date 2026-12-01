/** The planned Board and executive positions. A person is shown in a position when their record in /admin picks it; otherwise the page shows "To be confirmed". */
export type Position = { value: string; role: string; team: 'board' | 'executive'; category?: 'leadership' | 'executive' | 'non-executive' | 'independent'; group?: string }
const b = (value: string, role: string, category: Position['category']): Position => ({ value, role, team: 'board', category })
const e = (value: string, role: string, group?: string): Position => ({ value, role, team: 'executive', group })
export const POSITIONS: Position[] = [
  b('board-chair', 'Board Chairperson', 'leadership'), b('board-deputy', 'Deputy Chairperson', 'leadership'), b('board-ceo', 'Group Chief Executive Officer', 'executive'),
  b('board-ned-1', 'Non-Executive Director', 'non-executive'), b('board-ned-2', 'Non-Executive Director', 'non-executive'), b('board-ned-3', 'Non-Executive Director', 'non-executive'),
  b('board-ind-1', 'Independent Non-Executive Director', 'independent'), b('board-ind-2', 'Independent Non-Executive Director', 'independent'), b('board-ind-3', 'Independent Non-Executive Director', 'independent'),
  b('board-fin', 'Executive Director – Finance', 'executive'), b('board-ops', 'Executive Director – Banking Operations', 'executive'),
  e('exec-ceo', 'Group Chief Executive Officer (CEO)', 'Group leadership'), e('exec-coo', 'Chief Operating Officer (COO)'),
  e('exec-cfo', 'Chief Financial Officer (CFO)', 'Finance and risk'), e('exec-cro', 'Chief Risk Officer (CRO)'),
  e('exec-cto', 'Chief Technology Officer (CTO)', 'Technology and security'), e('exec-ciso', 'Chief Information Security Officer (CISO)'), e('exec-cdbo', 'Chief Digital Banking Officer'),
  e('exec-cco', 'Chief Credit Officer', 'Banking and credit'), e('exec-ccbo', 'Chief Commercial Banking Officer'), e('exec-crbo', 'Chief Retail Banking Officer'),
  e('exec-compliance', 'Chief Compliance Officer', 'Compliance, people and customers'), e('exec-chro', 'Chief Human Resources Officer (CHRO)'), e('exec-cmo', 'Chief Marketing Officer (CMO)'), e('exec-cxo', 'Chief Customer Experience Officer'),
]
export const positionOptions = POSITIONS.map(p => ({ label: `${p.team === 'board' ? 'Board' : 'Executive'}: ${p.role}${/-\d$/.test(p.value) ? ` (${p.value.slice(-1)})` : ''}`, value: p.value }))
