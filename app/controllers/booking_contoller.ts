/* eslint-disable @typescript-eslint/naming-convention */
import { HttpContext } from '@adonisjs/core/http'
import type { BookingType } from '#types/index'
// import { sendEmailNotifications } from '#utils/sendMail/mail_sender'
import axios from 'axios'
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

  async orderCreate({ request, response }: HttpContext): Promise<void> {
    try {
      const body = await request.body()
      const { location, date, time, varients, color, size, frame, type, registration, line_items } =
        await createBookingValidator.validate(body)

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
          order_number: shopifyOrder.order_number,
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
  /**
   * @orderCheckout
   * @description Create a new order record
   * @requestBody <createBookingValidator>
   * @response 200 {Object} Order created successfully.
   * @response 402 {Object} Missing required fields.
   * @response 500 {Object} An error occurred while processing the order.
   **/

  async orderCheckout({ request, response }: HttpContext): Promise<void> {
    try {
      const body = await request.body()
      const { location, date, time, varients, color, size, frame, type, registration, line_items } =
        await createBookingValidator.validate(body)

      let variantId = null

      if (line_items?.[0]?.variant_id) {
        variantId = line_items[0].variant_id
      }

      if (!variantId) {
        return response.badRequest({
          code: 400,
          message: 'Product variant not found. Cannot proceed.',
        })
      }

      // Convert variant ID to Storefront GID format
      const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`
      console.log('storefrontVariantId :>> ', storefrontVariantId)

      const graphqlQuery = {
        query: `
        mutation cartCreate($input: CartInput!) {
          cartCreate(input: $input) {
            cart {
              id
              checkoutUrl
            }
            userErrors {
              field
              message
            }
          }
        }
      `,
        variables: {
          input: {
            lines: [
              {
                quantity: 1,
                merchandiseId: storefrontVariantId,
              },
            ],
            attributes: [
              { key: 'location', value: location || '' },
              { key: 'date', value: date || '' },
              { key: 'time', value: time || '' },
              { key: 'varients', value: varients || '' },
              { key: 'color', value: color || '' },
              { key: 'size', value: size || '' },
              { key: 'registration', value: registration || '' },
              { key: 'frame', value: frame || '' },
              { key: 'type', value: type || '' },
            ],
          },
        },
      }
      const storefrontToken = process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
      const storeDomain = process.env.SHOPIFY_API_URL

      const shopifyResponse = await axios.post(
        `${storeDomain}/api/2025-07/graphql.json`,
        graphqlQuery,
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Storefront-Access-Token': storefrontToken,
          },
        }
      )

      const cartData = shopifyResponse?.data?.data?.cartCreate

      if (!cartData?.cart?.checkoutUrl) {
        return response.internalServerError({
          code: 500,
          message: 'Failed to create Shopify cart',
          error: cartData?.userErrors || 'Unknown error',
        })
      }

      return response.created({
        code: 200,
        message: 'Checkout created successfully',
        checkoutUrl: cartData.cart.checkoutUrl,
      })
    } catch (error) {
      console.error('Checkout creation error =>', error)
      return response.internalServerError({
        code: 500,
        message: 'An error occurred while creating checkout.',
        error: error.message || error,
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
