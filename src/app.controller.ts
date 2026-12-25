import { Public } from '@nestjs/authentication';
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';

@Public()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  health() {
    return this.appService.health();
  }
}
