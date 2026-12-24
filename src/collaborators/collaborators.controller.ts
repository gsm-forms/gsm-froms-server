import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type ChangeRole,
  changeRoleSchema,
  invitationIdSchema,
  type Invite,
  inviteSchema,
} from './collaborators.schema.js';
import { CollaboratorsService } from './collaborators.service.js';

@Controller()
export class CollaboratorsController {
  constructor(private readonly collaborators: CollaboratorsService) {}

  @Get('forms/:formId/collaborators')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.collaborators.list(user, formId);
  }

  @Post('forms/:formId/collaborators')
  invite(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: inviteSchema }) body: Invite,
  ) {
    return this.collaborators.invite(user, formId, body);
  }

  @Patch('forms/:formId/collaborators/:collaboratorId')
  changeRole(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('collaboratorId', { schema: invitationIdSchema }) id: number,
    @Body({ schema: changeRoleSchema }) body: ChangeRole,
  ) {
    return this.collaborators.changeRole(user, formId, id, body);
  }

  @Delete('forms/:formId/collaborators/:collaboratorId')
  @HttpCode(204)
  revoke(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('collaboratorId', { schema: invitationIdSchema }) id: number,
  ) {
    return this.collaborators.revoke(user, formId, id);
  }

  @Get('invitations')
  received(@CurrentUser() user: User) {
    return this.collaborators.received(user);
  }

  @Post('invitations/:invitationId/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: User,
    @Param('invitationId', { schema: invitationIdSchema }) id: number,
  ) {
    return this.collaborators.accept(user, id);
  }

  @Post('invitations/:invitationId/decline')
  @HttpCode(204)
  decline(
    @CurrentUser() user: User,
    @Param('invitationId', { schema: invitationIdSchema }) id: number,
  ) {
    return this.collaborators.decline(user, id);
  }
}
