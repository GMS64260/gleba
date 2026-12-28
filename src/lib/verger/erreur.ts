export class ErreurVerger extends Error {
  constructor(message: string, public status = 400, public champ?: string, public code?: string, public details?: Record<string, unknown>) { super(message) }
}
