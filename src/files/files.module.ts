import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalDisk, StorageModule } from '@nestjs/storage';
import type { Env } from '../config/env.schema.js';
import { FormsModule } from '../forms/forms.module.js';
import { ResponsesModule } from '../responses/responses.module.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

@Module({
  imports: [
    // S3로 옮기려면 여기서 S3Disk로 바꾼다
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        disks: {
          files: new LocalDisk({
            root: config.get('STORAGE_DIR', { infer: true }),
          }),
        },
      }),
    }),
    FormsModule,
    ResponsesModule,
  ],
  controllers: [FilesController],
  providers: [FilesService],
})
export class FilesModule {}
