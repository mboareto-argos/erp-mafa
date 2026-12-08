import { Global, Module } from '@nestjs/common';
import { OutboxService } from './outbox.service';

// Global como a auditoria: qualquer módulo grava eventos na própria
// transação sem importar o módulo do despachante (que depende de vendas e
// estoque).
@Global()
@Module({ providers: [OutboxService], exports: [OutboxService] })
export class OutboxModule {}
