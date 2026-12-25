import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormAccess } from './form-access.service.js';
import { FormMember } from './form-member.entity.js';
import { Form } from './form.entity.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Form, FormMember])],
  controllers: [FormsController],
  providers: [FormsService, FormAccess],
  // FormAccess는 폼 하위 모듈이 역할을 확인할 때, FormsService는 templates의 폼 생성이 쓴다
  exports: [FormAccess, FormsService],
})
export class FormsModule {}
