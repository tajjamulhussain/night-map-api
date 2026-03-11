import { DateTime } from 'luxon'
import { BaseModel, column, SnakeCaseNamingStrategy } from '@adonisjs/lucid/orm'

BaseModel.namingStrategy = new SnakeCaseNamingStrategy()

export default class Booking extends BaseModel {
  @column({ isPrimary: true })
  // @no-swagger
  declare id: number

  @column()
  declare order_id: number

  @column()
  declare order_number: number

  @column()
  declare message: string

  @column()
  declare product: string

  @column()
  declare price: string

  @column()
  declare location: string

  @column()
  declare date: string

  @column()
  declare time: string

  @column()
  declare varients: string

  @column()
  declare color: string

  @column()
  declare size: string

  @column()
  declare registration: string

  @column()
  declare frame: string

  @column()
  declare type: string

  @column()
  declare status: 'in-process' | 'canceled' | 'completed'

  @column.dateTime({
    // @no-swagger
    autoCreate: true,
    serialize: (value) => value?.toLocaleString(DateTime.DATETIME_MED_WITH_WEEKDAY),
  })
  declare createdAt: DateTime

  @column.dateTime({
    // @no-swagger
    autoCreate: true,
    autoUpdate: true,
    serialize: (value) => value?.toLocaleString(DateTime.DATETIME_MED_WITH_WEEKDAY),
  })
  declare updatedAt: DateTime
}
