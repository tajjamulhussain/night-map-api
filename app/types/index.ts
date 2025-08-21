export interface BookingType {
  order_id: number
  order_number: number
  checkout_token: string
  message: string
  phone: string
  product: string
  price: string
  terms_and_condition: boolean
  status: 'in-process' | 'canceled' | 'completed'
}
