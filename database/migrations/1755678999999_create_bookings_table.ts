import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'bookings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.integer('order_id').notNullable()
      table.integer('order_number').notNullable()
      table.string('message').notNullable()
      table.string('product').notNullable()
      table.string('price').notNullable()
      table
        .enum('status', ['in-process', 'canceled', 'completed'])
        .notNullable()
        .defaultTo('in-process')
      table.timestamp('created_at').notNullable().defaultTo(this.now())
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
