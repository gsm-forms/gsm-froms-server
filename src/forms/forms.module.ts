import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormAccess } from './form-access.service.js';
import { FormEditor } from './form-editor.service.js';
import { FormMember } from './form-member.entity.js';
import { Form } from './form.entity.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Form, FormMember])],
  controllers: [FormsController],
  providers: [FormsService, FormAccess, FormEditor],
  // FormAccess는 역할 확인, FormEditor는 질문·분기 편집, FormsService는 templates의 폼 생성이 쓴다
  exports: [FormAccess, FormEditor, FormsService],
})
export class FormsModule {}
