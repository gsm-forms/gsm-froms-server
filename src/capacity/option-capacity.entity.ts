import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Form } from '../forms/form.entity.js';

@Entity('option_capacities')
export class OptionCapacity {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @PrimaryColumn({ type: 'char', length: 36 })
  optionId: string;

  @Column({ type: 'int', unsigned: true })
  questionId: number;

  @Column({ type: 'int', unsigned: true })
  capacity: number;

  @Column({ type: 'boolean', default: true })
  waitlist: boolean;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_option_capacities_form',
  })
  form: Form;
}
