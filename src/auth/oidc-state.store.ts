import {
  AuthenticationStorage,
  type OidcStateStore,
  type OidcTransaction,
} from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { OidcState } from './oidc-state.entity.js';

@Injectable()
export class TypeOrmOidcStateStore implements OidcStateStore {
  // 누구나 로그인을 시작할 수 있으니 쌓이는 개수에 상한을 둔다
  maxPending = 10_000;

  constructor(
    @InjectRepository(OidcState) private readonly states: Repository<OidcState>,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ oidcStates: this });
  }

  async saveOidcState(tx: OidcTransaction) {
    await this.states.delete({ expiresAt: LessThanOrEqual(tx.createdAt) });
    await this.states.insert({
      ...tx,
      nonce: tx.nonce ?? null,
      redirectTo: tx.redirectTo ?? null,
      link: tx.link ?? null,
    });
    const extra = (await this.states.count()) - this.maxPending;
    if (extra > 0) {
      await this.states.query(
        'DELETE FROM `oidc_states` ORDER BY `expiresAt` LIMIT ?',
        [extra],
      );
    }
  }

  async consumeOidcState(state: string) {
    const row = await this.states.findOneBy({ state });
    if (!row) return undefined;
    // 동시에 들어온 콜백 중 실제로 지운 하나만 로그인을 이어간다
    const { affected } = await this.states.delete({ state });
    if (affected !== 1) return undefined;
    const { nonce, redirectTo, link, ...rest } = row;
    return {
      ...rest,
      ...(nonce && { nonce }),
      ...(redirectTo && { redirectTo }),
      ...(link && { link }),
    };
  }
}
