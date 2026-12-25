import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Producer } from 'kafkajs';
import { CreateOrderDto } from './create-order.dto';
import { Order } from './order.entity';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order) private readonly repository: Repository<Order>,
    private readonly producer: Producer,
  ) {}

  async create(dto: CreateOrderDto) {
    const order = await this.repository.save(dto);
    await this.producer.send({
      topic: 'order.created',
      messages: [{ value: JSON.stringify(order) }],
    });
    return order;
  }
}
