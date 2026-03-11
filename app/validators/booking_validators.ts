import vine from '@vinejs/vine'

/**
 * Validates the consultation creation action
 */

// export const createBookingValidator = vine.compile(
//   vine.object({
//     // id: vine.number(),
//     note: vine.string().trim(),
//     order_number: vine.number(),
//     // token: vine.string(),
//     line_items: vine.array(
//       vine.object({
//         name: vine.string().trim(),
//         price: vine.string().trim(),
//       })
//     ),
//     note_attributes: vine.array(
//       vine.object({
//         name: vine.string().trim(),
//         value: vine.string().trim(),
//       })
//     ),
//   })
// )

export const createBookingValidator = vine.compile(
  vine.object({
    line_items: vine.array(
      vine.object({
        variant_id: vine.number(),
        quantity: vine.number().positive(),
        location: vine.string().optional(),
        date: vine.string().optional(),
        time: vine.string().optional(),
        varients: vine.string().optional(),
        color: vine.string().optional(),
        size: vine.string().optional(),
        registration: vine.string().optional(),
        frame: vine.string().optional(),
        type: vine.string().optional(),
      })
    ),
    location: vine.string().optional(),
    date: vine.string().optional(),
    time: vine.string().optional(),
    varients: vine.string().optional(),
    color: vine.string().optional(),
    size: vine.string().optional(),
    registration: vine.string().optional(),
    frame: vine.string().optional(),
    type: vine.string().optional(),
    image_url: vine.string().optional(),
    discount_code: vine.string().optional(),
    discountCode: vine.string().optional(),
  })
)
