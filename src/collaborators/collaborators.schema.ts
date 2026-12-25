import { z } from 'zod';
import { COLLABORATOR_ROLES } from './form-invitation.entity.js';
import { uint } from '../http/id.js';

const id = uint;
const role = z.enum(COLLABORATOR_ROLES);

export const inviteSchema = z.strictObject({ studentId: id, role });
export type Invite = z.infer<typeof inviteSchema>;

export const changeRoleSchema = z.strictObject({ role });
export type ChangeRole = z.infer<typeof changeRoleSchema>;

export const invitationIdSchema = z.coerce.number().pipe(id);
