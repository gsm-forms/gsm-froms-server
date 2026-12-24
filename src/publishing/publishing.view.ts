import type { Form } from '../forms/form.entity.js';

type SettingsColumns = Pick<
  Form,
  | 'visibility'
  | 'openAt'
  | 'closeAt'
  | 'allowEdit'
  | 'editUntil'
  | 'anonymity'
  | 'resultVisibility'
>;

export const toSettings = (f: SettingsColumns) => ({
  visibility: f.visibility,
  openAt: f.openAt,
  closeAt: f.closeAt,
  allowEdit: f.allowEdit,
  editUntil: f.editUntil,
  anonymity: f.anonymity,
  resultVisibility: f.resultVisibility,
});

export const respondUrl = (frontendUrl: string, formId: number) =>
  new URL(`/forms/${formId}/respond`, frontendUrl).href;
