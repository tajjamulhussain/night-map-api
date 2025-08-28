/* eslint-disable @typescript-eslint/naming-convention */
import { HttpContext } from '@adonisjs/core/http'
import type { BookingType } from '#types/index'
// import { sendEmailNotifications } from '#utils/sendMail/mail_sender'
import Booking from '#models/booking'
import { createBookingValidator } from '#validators/booking_validators'
import HttpCodes from '../enums/http_codes.js'
import { usePost } from '../helper/use_axios.js'
// import Mail from '@adonisjs/mail/services/main'
// import env from '#start/env'

export default class BookingController {
  /**
   * @index
   * @description Get all Orders for the given date
   * @response 200 {Object} Retrieve data successfully.
   * @response 404 {Object} Not Found.
   * @response 500 {Object} Failed to fetch Records'.
   **/

  async index({ response }: HttpContext) {
    try {
      const orders = await Booking.query()

      if (orders.length > 0) {
        return response.ok({
          code: HttpCodes.SUCCESS,
          message: 'Retrieve data successfully',
          result: orders,
        })
      }
      return response.ok({
        code: HttpCodes.NOT_FOUND,
        message: 'Not found',
      })
    } catch (error) {
      return response.internalServerError({
        code: HttpCodes.SERVER_ERROR,
        message: 'Failed to fetch Records',
        error: error.message,
      })
    }
  }

  /**
   * @orderCreate
   * @description Create a new order record
   * @requestBody <createBookingValidator>
   * @response 200 {Object} Order created successfully.
   * @response 402 {Object} Missing required fields.
   * @response 500 {Object} An error occurred while processing the order.
   **/

  //   async orderCreate({ request, response }: HttpContext): Promise<void> {
  //     try {
  //       const body = request.body()
  //       // eslint-disable-next-line @typescript-eslint/naming-convention
  //       const { token, note, line_items, order_number, note_attributes } =
  //         await createBookingValidator.validate(body)

  //       // Try to get productId from first line_item (if present)
  //       const productId =
  //         line_items &&
  //         line_items[0] &&
  //         ('product_id' in line_items[0]
  //           ? (line_items[0] as any).product_id
  //           : (line_items[0] as any).id)
  //       let productDetail = null
  //       if (productId) {
  //         try {
  //           const productEndpoint = `/admin/api/2025-07/products/${productId}.json`
  //           // Use GET for product details
  //           const productResponse = await usePost(productEndpoint, { method: 'GET' })
  //           if (productResponse && productResponse.data && productResponse.data.product) {
  //             productDetail = productResponse.data.product
  //           }
  //         } catch (err) {
  //           console.error('Failed to fetch product details:', err)
  //         }
  //       }

  //       // Prepare Shopify order payload
  //       const shopifyOrderPayload = {
  //         order: {
  //           line_items,
  //           note,
  //           note_attributes,
  //         },
  //       }

  //       // Place order in Shopify
  //       try {
  //         const shopifyOrderEndpoint = `/admin/api/2025-07/orders.json`
  //         const shopifyResponse = await usePost(shopifyOrderEndpoint, shopifyOrderPayload)
  //         // Shopify response is likely wrapped in .data
  //         const shopifyOrder =
  //           shopifyResponse && shopifyResponse.data && shopifyResponse.data.order
  //             ? shopifyResponse.data.order
  //             : null
  //         if (!shopifyOrder || !shopifyOrder.id) {
  //           return response.internalServerError({
  //             code: 500,
  //             message: 'Failed to create order in Shopify',
  //             error: shopifyResponse,
  //           })
  //         }

  //         // Save consultation in DB (only required fields)
  //         const newConsultation: Partial<BookingType> = {
  //           order_id: shopifyOrder.id,
  //           checkout_token: token,
  //           order_number: shopifyOrder.order_number || order_number,
  //           message: note,
  //           product: productDetail ? productDetail.title : line_items[0]?.name || '',
  //           price: productDetail
  //             ? productDetail.variants[0]?.price + '$'
  //             : line_items[0]?.price + '$',
  //           terms_and_condition:
  //             note_attributes.find((attr: Attribute) => attr.name === 'terms_and_condition')
  //               ?.value === 'true',
  //           status: 'in-process',
  //         }
  //         const consultation = await Booking.create(newConsultation)

  //         return response.created({
  //           code: 200,
  //           message: 'Order created successfully',
  //           result: consultation,
  //         })
  //       } catch (shopifyError) {
  //         console.error('Shopify order creation failed:', shopifyError)
  //         return response.internalServerError({
  //           code: 500,
  //           message: 'Failed to create order in Shopify',
  //           error: shopifyError?.response?.data || shopifyError.toString(),
  //         })
  //       }
  //     } catch (error) {
  //       console.error('error ==>', error)
  //       if (error.code === 'E_VALIDATION_ERROR') {
  //         return response.status(error.status).json({
  //           code: error.status,
  //           message: 'Validation failed',
  //           errors: error.messages[0].message,
  //         })
  //       }
  //       return response.internalServerError({
  //         code: 500,
  //         message: 'An error occurred while processing the order.',
  //       })
  //     }
  //   }
  async orderCreate({ request, response }: HttpContext): Promise<void> {
    try {
      const body = await request.body()
      const {
        note,
        location,
        date,
        time,
        varients,
        color,
        size,
        frame,
        type,
        registration,
        line_items,
        order_number,
      } = await createBookingValidator.validate(body)

      let variantId = null
      let productDetail = null

      // Use variant_id directly if provided
      if (line_items?.[0]?.variant_id) {
        variantId = line_items[0].variant_id
      } else if ((line_items?.[0] as any)?.product_id) {
        const productId = (line_items[0] as any).product_id
        try {
          const productResponse = await usePost(
            `/admin/api/2025-07/products/${productId}/variants.json`,
            { method: 'GET' }
          )
          console.log('productResponse :>> ', productResponse)
          productDetail = productResponse?.data?.variants?.[0]
          variantId = productDetail?.id
          console.log('productDetail :>> ', productDetail)
        } catch (err) {
          console.error('Failed to fetch product variants:', err)
        }
      }

      if (!variantId) {
        return response.badRequest({
          code: 400,
          message: 'Product variant not found. Cannot proceed with order creation.',
        })
      }

      const shopifyLineItems = [{ variant_id: variantId, quantity: 1 }]
      const shopifyOrderPayload = {
        order: {
          line_items: shopifyLineItems,
          note,
          note_attributes: [
            { name: 'location', value: location || '' },
            { name: 'date', value: date || '' },
            { name: 'time', value: time || '' },
            { name: 'varients', value: varients || '' },
            { name: 'color', value: color || '' },
            { name: 'size', value: size || '' },
            { name: 'registration', value: registration || '' },
            { name: 'frame', value: frame || '' },
            { name: 'type', value: type || '' },
          ],
        },
      }

      try {
        const shopifyResponse = await usePost('/admin/api/2025-07/orders.json', shopifyOrderPayload)
        const shopifyOrder = shopifyResponse?.data?.order

        if (!shopifyOrder?.id) {
          return response.internalServerError({
            code: 500,
            message: 'Failed to create order in Shopify.',
            error: shopifyResponse,
          })
        }

        const newOrder: Partial<BookingType> = {
          order_id: shopifyOrder.id,
          order_number: shopifyOrder.order_number || order_number,
          message: note,
          product: productDetail?.title || 'N/A',
          price: shopifyOrder?.total_price ? `${shopifyOrder.total_price}$` : 'N/A',
          location: location || '',
          date: date || '',
          time: time || '',
          varients: varients || '',
          color: color || '',
          size: size || '',
          registration: registration || '',
          frame: frame || '',
          type: type || '',
          status: 'in-process',
        }

        const order = await Booking.create(newOrder)

        return response.created({
          code: 200,
          message: 'Order created successfully',
          result: order,
        })
      } catch (shopifyError) {
        console.error('Shopify order creation failed:', shopifyError)
        return response.internalServerError({
          code: 500,
          message: 'Failed to create order in Shopify.',
          error: shopifyError?.response?.data || shopifyError.toString(),
        })
      }
    } catch (error) {
      console.error('Error in orderCreate =>', error)
      if (error.code === 'E_VALIDATION_ERROR') {
        return response.status(error.status).json({
          code: error.status,
          message: 'Validation failed',
          errors: error.messages?.[0]?.message,
        })
      }
      return response.internalServerError({
        code: 500,
        message: 'An error occurred while processing the order.',
      })
    }
  }

  async orderCancel({ request, response }: HttpContext): Promise<void> {
    try {
      const orderNumber = request.param('id') // Keep it as string

      if (!orderNumber) {
        return response.badRequest({
          code: 400,
          message: 'Order ID is required',
        })
      }

      // Use string in where clause
      const order = await Booking.query().where('order_number', orderNumber).first()

      console.log('order :>> ', order)

      if (!order) {
        return response.notFound({
          code: 404,
          message: 'Order not found',
        })
      }

      if (order.status === 'canceled') {
        return response.badRequest({
          code: 400,
          message: 'Consultation is already canceled',
        })
      }

      const orderId = order.order_id
      console.log('order_id :>> ', orderId)

      if (!orderId) {
        return response.badRequest({
          code: 400,
          message: 'Order ID not found in consultation',
        })
      }
      try {
        const cancelEndpoint = `/admin/api/2025-04/orders/${orderId}/cancel.json`
        await usePost(cancelEndpoint, {})
      } catch (shopifyError) {
        console.error('Error canceling Shopify order:', shopifyError)
        return response.internalServerError({
          code: 500,
          message: 'Failed to cancel order in Shopify.',
          error: shopifyError?.response?.data || shopifyError.toString(),
        })
      }
      order.status = 'canceled'
      await order.save()

      return response.ok({
        code: 200,
        message: 'Consultation and Shopify order canceled successfully',
        result: order,
      })
    } catch (error) {
      console.error(error)
      return response.internalServerError({
        code: 500,
        message: 'An error occurred while canceling the consultation.',
      })
    }
  }
}
