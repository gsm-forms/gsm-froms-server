export const respondUrl = (frontendUrl: string, formId: number) =>
  new URL(`/forms/${formId}/respond`, frontendUrl).href;
