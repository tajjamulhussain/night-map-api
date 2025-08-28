export interface BookingType {
  order_id: number
  order_number: number
  checkout_token: string
  message: string
  phone: string
  product: string
  price: string
  location: string
  date: string
  time: string
  varients: string
  color: string
  size: string
  registration: string
  frame: string
  type: string
  status: 'in-process' | 'canceled' | 'completed'
}
