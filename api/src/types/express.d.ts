import type { Role } from '../lib/roles.js';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        roles: Role[];
        mustChangePassword: boolean;
      };
    }
  }
}

export {};