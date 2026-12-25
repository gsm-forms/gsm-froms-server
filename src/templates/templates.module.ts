import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { TemplateEditorController } from './template-editor.controller.js';
import { TemplateEditorService } from './template-editor.service.js';
import { TemplatesController } from './templates.controller.js';
import { TemplatesService } from './templates.service.js';

@Module({
  imports: [FormsModule],
  controllers: [TemplatesController, TemplateEditorController],
  providers: [TemplatesService, TemplateEditorService],
})
export class TemplatesModule {}
