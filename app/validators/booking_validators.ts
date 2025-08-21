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
    // token: vine.string().trim(), // Optional but expected in your controller
    note: vine.string().trim(),
    order_number: vine.number(),
    line_items: vine.array(
      vine.object({
        variant_id: vine.number(),
        quantity: vine.number().positive(),
      })
    ),
    // note_attributes: vine.array(
    //   vine.object({
    //     name: vine.string().trim(),
    //     value: vine.string().trim(),
    //   })
    // ),
  })
)
