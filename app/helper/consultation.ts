import { DateTime } from 'luxon'
import Booking from '#models/booking'
import { BookingType } from '#types/index'

// export const getOrdersByDate = async (date: DateTime): Promise<ConsultationType[]> => {
//   try {
//     const startOfDay = date.startOf('day').toISODate()!
//     console.log('date==>', startOfDay)
//     const endOfDay = date.endOf('day').toISODate()!
//     const orders = await Consultation.query().whereBetween('date', [startOfDay, endOfDay]).exec()

//     const ordersData = orders.map((o) => ({
//       ...o.toJSON(),
//       ...o.$extras,
//     }))
//     console.log(`Total orders retrieved: ${orders.length}`)
//     return ordersData as ConsultationType[]
//   } catch (error) {
//     console.log('Error fetching orders:', error)
//     throw new Error(`Could not fetch orders: ${error.message}`)
//   }
// }
export const getOrdersByDate = async (date: DateTime): Promise<BookingType[]> => {
  try {
    const formattedDate = date.toFormat('MM-dd-yyyy')
    console.log('Querying for date:', formattedDate)

    const orders = await Booking.query().where('date', formattedDate).exec()

    const ordersData = orders.map((o) => ({
      ...o.toJSON(),
      ...o.$extras,
    }))

    console.log(`Total orders retrieved: ${orders.length}`)
    return ordersData as BookingType[]
  } catch (error) {
    console.log('Error fetching orders:', error)
    throw new Error(`Could not fetch orders: ${error.message}`)
  }
}
