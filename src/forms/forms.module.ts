import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormSection } from '../questions/form-section.entity.js';
import { Question } from '../questions/question.entity.js';
import { FormAccess } from './form-access.service.js';
import { FormMember } from './form-member.entity.js';
import { Form } from './form.entity.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Form, FormMember, FormSection, Question]),
  ],
  controllers: [FormsController],
  providers: [FormsService, FormAccess],
  exports: [FormAccess], // 질문·분기 등 폼 하위 모듈이 역할을 확인할 때 쓴다
})
export class FormsModule {}
