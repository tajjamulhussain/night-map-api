// /* eslint-disable @typescript-eslint/naming-convention */
// import { HttpContext } from '@adonisjs/core/http'
// import type { BookingType } from '#types/index'
// // import { sendEmailNotifications } from '#utils/sendMail/mail_sender'
// import axios from 'axios'
// import Booking from '#models/booking'
// import { createBookingValidator } from '#validators/booking_validators'
// import HttpCodes from '../enums/http_codes.js'
// import { usePost } from '../helper/use_axios.js'
// import fs from 'node:fs/promises'
// import path from 'node:path'
// import FormData from 'form-data'
// import mime from 'mime-types'
// // import Mail from '@adonisjs/mail/services/main'
// import Env from '#start/env'

// export default class BookingController {
//   /**
//    * @index
//    * @description Get all Orders for the given date
//    * @response 200 {Object} Retrieve data successfully.
//    * @response 404 {Object} Not Found.
//    * @response 500 {Object} Failed to fetch Records'.
//    **/

//   async index({ response }: HttpContext) {
//     try {
//       const orders = await Booking.query()

//       if (orders.length > 0) {
//         return response.ok({
//           code: HttpCodes.SUCCESS,
//           message: 'Retrieve data successfully',
//           result: orders,
//         })
//       }
//       return response.ok({
//         code: HttpCodes.NOT_FOUND,
//         message: 'Not found',
//       })
//     } catch (error) {
//       return response.internalServerError({
//         code: HttpCodes.SERVER_ERROR,
//         message: 'Failed to fetch Records',
//         error: error.message,
//       })
//     }
//   }

//   /**
//    * @orderCreate
//    * @description Create a new order record
//    * @requestBody <createBookingValidator>
//    * @response 200 {Object} Order created successfully.
//    * @response 402 {Object} Missing required fields.
//    * @response 500 {Object} An error occurred while processing the order.
//    **/

//   async orderCreate({ request, response }: HttpContext): Promise<void> {
//     try {
//       const body = await request.body()
//       const { location, date, time, varients, color, size, frame, type, registration, line_items } =
//         await createBookingValidator.validate(body)

//       let variantId = null
//       let productDetail = null

//       // Use variant_id directly if provided
//       if (line_items?.[0]?.variant_id) {
//         variantId = line_items[0].variant_id
//       } else if ((line_items?.[0] as any)?.product_id) {
//         const productId = (line_items[0] as any).product_id
//         try {
//           const productResponse = await usePost(
//             `/admin/api/2025-07/products/${productId}/variants.json`,
//             { method: 'GET' }
//           )
//           console.log('productResponse :>> ', productResponse)
//           productDetail = productResponse?.data?.variants?.[0]
//           variantId = productDetail?.id
//           console.log('productDetail :>> ', productDetail)
//         } catch (err) {
//           console.error('Failed to fetch product variants:', err)
//         }
//       }

//       if (!variantId) {
//         return response.badRequest({
//           code: 400,
//           message: 'Product variant not found. Cannot proceed with order creation.',
//         })
//       }

//       const shopifyLineItems = [{ variant_id: variantId, quantity: 1 }]
//       const shopifyOrderPayload = {
//         order: {
//           line_items: shopifyLineItems,
//           note_attributes: [
//             { name: 'location', value: location || '' },
//             { name: 'date', value: date || '' },
//             { name: 'time', value: time || '' },
//             { name: 'varients', value: varients || '' },
//             { name: 'color', value: color || '' },
//             { name: 'size', value: size || '' },
//             { name: 'registration', value: registration || '' },
//             { name: 'frame', value: frame || '' },
//             { name: 'type', value: type || '' },
//           ],
//         },
//       }

//       try {
//         const shopifyResponse = await usePost('/admin/api/2025-07/orders.json', shopifyOrderPayload)
//         const shopifyOrder = shopifyResponse?.data?.order

//         if (!shopifyOrder?.id) {
//           return response.internalServerError({
//             code: 500,
//             message: 'Failed to create order in Shopify.',
//             error: shopifyResponse,
//           })
//         }

//         const newOrder: Partial<BookingType> = {
//           order_id: shopifyOrder.id,
//           order_number: shopifyOrder.order_number,
//           product: productDetail?.title || 'N/A',
//           price: shopifyOrder?.total_price ? `${shopifyOrder.total_price}$` : 'N/A',
//           location: location || '',
//           date: date || '',
//           time: time || '',
//           varients: varients || '',
//           color: color || '',
//           size: size || '',
//           registration: registration || '',
//           frame: frame || '',
//           type: type || '',
//           status: 'in-process',
//         }

//         const order = await Booking.create(newOrder)

//         return response.created({
//           code: 200,
//           message: 'Order created successfully',
//           result: order,
//         })
//       } catch (shopifyError) {
//         console.error('Shopify order creation failed:', shopifyError)
//         return response.internalServerError({
//           code: 500,
//           message: 'Failed to create order in Shopify.',
//           error: shopifyError?.response?.data || shopifyError.toString(),
//         })
//       }
//     } catch (error) {
//       console.error('Error in orderCreate =>', error)
//       if (error.code === 'E_VALIDATION_ERROR') {
//         return response.status(error.status).json({
//           code: error.status,
//           message: 'Validation failed',
//           errors: error.messages?.[0]?.message,
//         })
//       }
//       return response.internalServerError({
//         code: 500,
//         message: 'An error occurred while processing the order.',
//       })
//     }
//   }
//   /**
//    * @orderCheckout
//    * @description Create a new order record
//    * @requestBody <createBookingValidator>
//    * @response 200 {Object} Order created successfully.
//    * @response 402 {Object} Missing required fields.
//    * @response 500 {Object} An error occurred while processing the order.
//    **/

//   // async orderCheckout({ request, response }: HttpContext): Promise<void> {
//   //   try {
//   //     const body = await request.body()
//   //     const {
//   //       location,
//   //       date,
//   //       time,
//   //       varients,
//   //       color,
//   //       size,
//   //       frame,
//   //       type,
//   //       registration,
//   //       line_items,
//   //       image_url,
//   //     } = body

//   //     let variantId = null
//   //     if (line_items?.[0]?.variant_id) {
//   //       variantId = line_items[0].variant_id
//   //     }
//   //     if (!variantId) {
//   //       return response.badRequest({
//   //         code: 400,
//   //         message: 'Product variant not found. Cannot proceed.',
//   //       })
//   //     }

//   //     // Shopify checkout logic
//   //     const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`
//   //     const graphqlQuery = {
//   //       query: `
//   //       mutation cartCreate($input: CartInput!) {
//   //         cartCreate(input: $input) {
//   //           cart {
//   //             id
//   //             checkoutUrl
//   //           }
//   //           userErrors {
//   //             field
//   //             message
//   //           }
//   //         }
//   //       }
//   //     `,
//   //       variables: {
//   //         input: {
//   //           lines: [
//   //             {
//   //               quantity: 1,
//   //               merchandiseId: storefrontVariantId,
//   //             },
//   //           ],
//   //           attributes: [
//   //             { key: 'location', value: location || '' },
//   //             { key: 'date', value: date || '' },
//   //             { key: 'time', value: time || '' },
//   //             { key: 'varients', value: varients || '' },
//   //             { key: 'color', value: color || '' },
//   //             { key: 'size', value: size || '' },
//   //             { key: 'registration', value: registration || '' },
//   //             { key: 'frame', value: frame || '' },
//   //             { key: 'type', value: type || '' },
//   //           ],
//   //         },
//   //       },
//   //     }

//   //     const storefrontToken = process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
//   //     const storeDomain = process.env.SHOPIFY_API_URL

//   //     const shopifyResponse = await axios.post(
//   //       `${storeDomain}/api/2025-07/graphql.json`,
//   //       graphqlQuery,
//   //       {
//   //         headers: {
//   //           'Content-Type': 'application/json',
//   //           'X-Shopify-Storefront-Access-Token': storefrontToken,
//   //         },
//   //       }
//   //     )

//   //     const cartData = shopifyResponse?.data?.data?.cartCreate
//   //     if (!cartData?.cart?.checkoutUrl) {
//   //       return response.internalServerError({
//   //         code: 500,
//   //         message: 'Failed to create Shopify cart',
//   //         error: cartData?.userErrors || 'Unknown error',
//   //       })
//   //     }

//   //     // ✅ Fixed Gelato payload
//   //     const gelatoOrderPayload = {
//   //       orderType: 'order',
//   //       orderReferenceId: `booking_${Date.now()}`,
//   //       currency: 'USD',
//   //       shippingAddress: {
//   //         firstName: 'John', // TODO: replace with real customer data
//   //         lastName: 'Doe',
//   //         addressLine1: location || '',
//   //         city: 'New York', // TODO: map from Shopify shipping
//   //         state: 'NY',
//   //         postCode: '10001',
//   //         country: 'US',
//   //         email: 'customer@example.com',
//   //         phone: '+11234567890',
//   //       },
//   //       items: [
//   //         {
//   //           itemReferenceId: 'item1',
//   //           productUid: varients || '', // ⚠️ Must be Gelato productUid, not Shopify variantId
//   //           quantity: 1,
//   //           files: [
//   //             {
//   //               type: 'default',
//   //               url: image_url || '',
//   //             },
//   //           ],
//   //         },
//   //       ],
//   //       metadata: [
//   //         { key: 'color', value: color || '' },
//   //         { key: 'size', value: size || '' },
//   //         { key: 'frame', value: frame || '' },
//   //         { key: 'type', value: type || '' },
//   //         { key: 'registration', value: registration || '' },
//   //         { key: 'date', value: date || '' },
//   //         { key: 'time', value: time || '' },
//   //       ],
//   //     }

//   //     const gelatoApiKey = process.env.GELATO_API_KEY
//   //     try {
//   //       const gelatoResponse = await axios.post(
//   //         'https://order.gelatoapis.com/v3/orders',
//   //         gelatoOrderPayload,
//   //         {
//   //           headers: {
//   //             'Content-Type': 'application/json',
//   //             'X-API-KEY': gelatoApiKey,
//   //           },
//   //         }
//   //       )

//   //       const gelatoOrder = gelatoResponse?.data
//   //       if (!gelatoOrder?.id) {
//   //         return response.internalServerError({
//   //           code: 500,
//   //           message: 'Failed to create order in Gelato.',
//   //           error: gelatoOrder,
//   //         })
//   //       }

//   //       return response.created({
//   //         code: 200,
//   //         message: 'Checkout and Gelato order created successfully',
//   //         checkoutUrl: cartData.cart.checkoutUrl,
//   //         gelatoOrder: gelatoOrder,
//   //       })
//   //     } catch (gelatoError) {
//   //       console.error('Gelato order creation failed:', gelatoError.response?.data)
//   //       return response.internalServerError({
//   //         code: 500,
//   //         message: 'Failed to create order in Gelato.',
//   //         error: gelatoError?.response?.data || gelatoError.toString(),
//   //       })
//   //     }
//   //   } catch (error) {
//   //     console.error('Checkout and Gelato error =>', error)
//   //     return response.internalServerError({
//   //       code: 500,
//   //       message: 'An error occurred while creating checkout and Gelato order.',
//   //       error: error.message || error,
//   //     })
//   //   }
//   // }
//   // async orderCheckout({ request, response }: HttpContext): Promise<void> {
//   //   try {
//   //     const body = request.body()
//   //     const { location, date, time, varients, color, size, frame, type, registration, line_items } =
//   //       body

//   //     // Validate Shopify variant
//   //     const variantId = line_items?.[0]?.variant_id || null
//   //     if (!variantId) {
//   //       return response.badRequest({
//   //         code: 400,
//   //         message: 'Product variant not found. Cannot proceed.',
//   //       })
//   //     }

//   //     // Create Shopify checkout cart
//   //     const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`
//   //     const graphqlQuery = {
//   //       query: `
//   //         mutation cartCreate($input: CartInput!) {
//   //           cartCreate(input: $input) {
//   //             cart {
//   //               id
//   //               checkoutUrl
//   //             }
//   //             userErrors {
//   //               field
//   //               message
//   //             }
//   //           }
//   //         }
//   //       `,
//   //       variables: {
//   //         input: {
//   //           lines: [
//   //             {
//   //               quantity: 1,
//   //               merchandiseId: storefrontVariantId,
//   //             },
//   //           ],
//   //           attributes: [
//   //             { key: 'location', value: location || '' },
//   //             { key: 'date', value: date || '' },
//   //             { key: 'time', value: time || '' },
//   //             { key: 'varients', value: varients || '' },
//   //             { key: 'color', value: color || '' },
//   //             { key: 'size', value: size || '' },
//   //             { key: 'registration', value: registration || '' },
//   //             { key: 'frame', value: frame || '' },
//   //             { key: 'type', value: type || '' },
//   //           ],
//   //         },
//   //       },
//   //     }

//   //     const storefrontToken = process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
//   //     const storeDomain = process.env.SHOPIFY_API_URL

//   //     const shopifyResponse = await axios.post(
//   //       `${storeDomain}/api/2025-07/graphql.json`,
//   //       graphqlQuery,
//   //       {
//   //         headers: {
//   //           'Content-Type': 'application/json',
//   //           'X-Shopify-Storefront-Access-Token': storefrontToken,
//   //         },
//   //       }
//   //     )

//   //     const cartData = shopifyResponse?.data?.data?.cartCreate
//   //     if (!cartData?.cart?.checkoutUrl) {
//   //       return response.internalServerError({
//   //         code: 500,
//   //         message: 'Failed to create Shopify cart',
//   //         error: cartData?.userErrors || 'Unknown error',
//   //       })
//   //     }

//   //     // ✅ Return only checkout URL here
//   //     return response.ok({
//   //       code: 200,
//   //       message: 'Checkout created successfully',
//   //       checkoutUrl: cartData.cart.checkoutUrl,
//   //     })
//   //   } catch (error) {
//   //     console.error('Checkout error =>', error.response?.data || error)
//   //     return response.internalServerError({
//   //       code: 500,
//   //       message: 'An error occurred while creating checkout',
//   //       error: error.response?.data || error.message || error,
//   //     })
//   //   }
//   // }
//   // async orderPaid({ request, response }: HttpContext) {
//   //   try {
//   //     const shopifyOrder = request.body()

//   //     // Extract shipping + line item
//   //     const shipping = shopifyOrder.shipping_address
//   //     const lineItem = shopifyOrder.line_items[0]

//   //     // ⚠️ Map Shopify variant → Gelato productUid
//   //     const gelatoProductUid =
//   //       'apparel_product_gca_t-shirt_gsc_crewneck_gcu_unisex_gqa_classic_gsi_m_gco_white_gpr_4-0'

//   //     const gelatoPayload = {
//   //       orderType: 'order',
//   //       orderReferenceId: `shopify_${shopifyOrder.id}`,
//   //       currency: shopifyOrder.currency,
//   //       shippingAddress: {
//   //         firstName: shipping.first_name,
//   //         lastName: shipping.last_name,
//   //         addressLine1: shipping.address1,
//   //         city: shipping.city,
//   //         state: shipping.province_code,
//   //         postCode: shipping.zip,
//   //         country: shipping.country_code,
//   //         email: shopifyOrder.email,
//   //         phone: shipping.phone || '+11234567890',
//   //       },
//   //       items: [
//   //         {
//   //           itemReferenceId: `item_${lineItem.id}`,
//   //           productUid: gelatoProductUid,
//   //           quantity: lineItem.quantity,
//   //           files: [
//   //             {
//   //               type: 'default',
//   //               url: lineItem.properties?.design_url || '',
//   //             },
//   //           ],
//   //         },
//   //       ],
//   //     }

//   //     const gelatoResponse = await axios.post(
//   //       'https://order.gelatoapis.com/v3/orders',
//   //       gelatoPayload,
//   //       {
//   //         headers: {
//   //           'Content-Type': 'application/json',
//   //           'X-API-KEY': process.env.GELATO_API_KEY,
//   //         },
//   //       }
//   //     )

//   //     return response.ok({
//   //       message: 'Gelato order created after Shopify payment',
//   //       gelatoOrder: gelatoResponse.data,
//   //     })
//   //   } catch (error) {
//   //     console.error('Gelato order failed =>', error.response?.data || error)
//   //     return response.internalServerError({
//   //       message: 'Failed to create Gelato order',
//   //       error: error.response?.data || error.message,
//   //     })
//   //   }
//   // }

//   async uploadImage({ request, response }: HttpContext) {
//     try {
//       const file = request.file('file')
//       if (!file) {
//         return response.badRequest({ message: 'No file uploaded' })
//       }

//       const buffer = await fs.readFile(file.tmpPath!)
//       const filename = file.clientName || 'upload.png'

//       // ✅ Determine correct MIME type
//       let mimeType = file.type
//       if (!mimeType || mimeType === 'image') {
//         mimeType = mime.lookup(filename) || 'image/png'
//       }

//       console.log('🔹 Uploading file:', {
//         filename,
//         mimeType,
//         size: buffer.length,
//       })

//       // 1️⃣ Request staged upload from Shopify
//       const stagedUploadResp = await axios.post(
//         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//         {
//           query: `
//             mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
//               stagedUploadsCreate(input: $input) {
//                 stagedTargets {
//                   url
//                   resourceUrl
//                   parameters {
//                     name
//                     value
//                   }
//                 }
//                 userErrors {
//                   field
//                   message
//                 }
//               }
//             }
//           `,
//           variables: {
//             input: [
//               {
//                 resource: 'FILE',
//                 filename,
//                 mimeType,
//                 fileSize: buffer.length.toString(), // ✅ Shopify needs fileSize as string
//                 httpMethod: 'POST',
//               },
//             ],
//           },
//         },
//         {
//           headers: {
//             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//             'Content-Type': 'application/json',
//           },
//         }
//       )

//       const stagedData = stagedUploadResp.data?.data?.stagedUploadsCreate
//       if (!stagedData?.stagedTargets?.length) {
//         console.error('❌ Shopify staged upload error:', stagedData?.userErrors)
//         return response.badRequest({
//           message: 'Shopify staged upload failed',
//           errors: stagedData?.userErrors || [],
//         })
//       }

//       const stagedTarget = stagedData.stagedTargets[0]
//       console.log('🔍 Staged upload target:', stagedTarget)

//       // 2️⃣ Upload file to Shopify’s signed S3 URL
//       const formData = new FormData()
//       for (const p of stagedTarget.parameters) {
//         formData.append(p.name, p.value)
//       }
//       formData.append('file', buffer, filename)

//       const uploadResp = await axios.post(stagedTarget.url, formData, {
//         headers: formData.getHeaders(),
//       })
//       console.log('✅ File uploaded to Shopify S3 URL, response status:', uploadResp.status)

//       // 3️⃣ Register file in Shopify
//       const fileResp = await axios.post(
//         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//         {
//           query: `
//             mutation fileCreate($files: [FileCreateInput!]!) {
//               fileCreate(files: $files) {
//                 files {
//                   alt
//                   createdAt
//                   preview {
//                     image {
//                       url
//                     }
//                   }
//                 }
//                 userErrors {
//                   field
//                   message
//                 }
//               }
//             }
//           `,
//           variables: {
//             files: [
//               {
//                 alt: filename,
//                 originalSource: stagedTarget.resourceUrl,
//               },
//             ],
//           },
//         },
//         {
//           headers: {
//             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//             'Content-Type': 'application/json',
//           },
//         }
//       )

//       const fileData = fileResp.data?.data?.fileCreate?.files?.[0]
//       if (!fileData) {
//         return response.internalServerError({
//           message: 'Failed to register file in Shopify',
//           fileResp: fileResp.data,
//         })
//       }

//       console.log('📄 Shopify registered file =>', fileData)

//       return response.ok({
//         url: fileData?.preview?.image?.url,
//         alt: fileData?.alt,
//         createdAt: fileData?.createdAt,
//       })
//     } catch (error: any) {
//       console.error('Upload error =>', error.response?.data || error.message)
//       return response.internalServerError({
//         message: 'Shopify upload failed',
//         error: error.response?.data || error.message,
//       })
//     }
//   }

//   async orderCheckout({ request, response }: HttpContext) {
//     try {
//       const rawData = request.input('data')
//       if (!rawData) {
//         return response.badRequest({ code: 400, message: 'Missing data field' })
//       }

//       let body: any
//       try {
//         body = JSON.parse(rawData)
//       } catch {
//         return response.badRequest({ code: 400, message: 'Invalid JSON in data field' })
//       }

//       const { line_items, location, date, time, color, size, frame, type, registration } = body

//       const variantId = line_items?.[0]?.variant_id
//       if (!variantId) {
//         return response.badRequest({ code: 400, message: 'Missing product variant_id' })
//       }

//       const image = request.file('image')
//       let uploadedFileUrl: string | null = null

//       if (image) {
//         // 🧠 Save file temporarily
//         const uploadPath = path.join(process.cwd(), 'tmp', image.clientName)
//         await image.move(uploadPath) // ✅ In v6, you can use `move(destinationPath)` directly

//         // Read the file as buffer

//         const buffer = await fs.readFile(uploadPath) // ✅ Correct
//         // const fileBase64 = buffer.toString('base64')

//         // Shopify staged upload
//         const stagedUploadResp = await axios.post(
//           `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//           {
//             query: `
//               mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
//                 stagedUploadsCreate(input: $input) {
//                   stagedTargets {
//                     url
//                     resourceUrl
//                     parameters { name value }
//                   }
//                   userErrors { field message }
//                 }
//               }
//             `,
//             variables: {
//               input: [
//                 {
//                   resource: 'FILE',
//                   filename: image.clientName,
//                   mimeType: image.headers['content-type'],
//                   httpMethod: 'POST',
//                 },
//               ],
//             },
//           },
//           {
//             headers: {
//               'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//               'Content-Type': 'application/json',
//             },
//           }
//         )

//         const stagedTarget = stagedUploadResp.data?.data?.stagedUploadsCreate?.stagedTargets?.[0]
//         if (!stagedTarget) {
//           return response.badRequest({ code: 400, message: 'Shopify staged upload failed' })
//         }

//         const formData = new FormData()
//         for (const p of stagedTarget.parameters) {
//           formData.append(p.name, p.value)
//         }
//         formData.append('file', buffer, {
//           filename: image.clientName,
//           contentType: image.headers['content-type'],
//         })

//         await axios.post(stagedTarget.url, formData, { headers: formData.getHeaders() })

//         // Register file in Shopify
//         const fileResp = await axios.post(
//           `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//           {
//             query: `
//               mutation fileCreate($files: [FileCreateInput!]!) {
//                 fileCreate(files: $files) {
//                   files {
//                     id
//                     alt
//                     preview {
//                       image { url }
//                     }
//                   }
//                   userErrors { field message }
//                 }
//               }
//             `,
//             variables: {
//               files: [
//                 {
//                   alt: 'Custom design file',
//                   originalSource: stagedTarget.resourceUrl,
//                 },
//               ],
//             },
//           },
//           {
//             headers: {
//               'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//               'Content-Type': 'application/json',
//             },
//           }
//         )

//         uploadedFileUrl = fileResp.data?.data?.fileCreate?.files?.[0]?.preview?.image?.url

//         // 🧹 Clean up file
//         await fs.unlink(uploadPath)
//       }

//       // ✅ 5️⃣ Create checkout/cart in Shopify Storefront API
//       const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`

//       const graphqlQuery = {
//         query: `
//           mutation cartCreate($input: CartInput!) {
//             cartCreate(input: $input) {
//               cart { id checkoutUrl }
//               userErrors { field message }
//             }
//           }
//         `,
//         variables: {
//           input: {
//             lines: [
//               {
//                 quantity: line_items?.[0]?.quantity || 1,
//                 merchandiseId: storefrontVariantId,
//                 attributes: [
//                   { key: 'location', value: location || '' },
//                   { key: 'date', value: date || '' },
//                   { key: 'time', value: time || '' },
//                   { key: 'color', value: color || '' },
//                   { key: 'size', value: size || '' },
//                   { key: 'frame', value: frame || '' },
//                   { key: 'type', value: type || '' },
//                   { key: 'registration', value: registration || '' },
//                   ...(uploadedFileUrl ? [{ key: 'file_url', value: uploadedFileUrl }] : []),
//                 ],
//               },
//             ],
//           },
//         },
//       }

//       const shopifyResponse = await axios.post(
//         `https://${process.env.SHOPIFY_STORE_DOMAIN}/api/2024-07/graphql.json`,
//         graphqlQuery,
//         {
//           headers: {
//             'Content-Type': 'application/json',
//             'X-Shopify-Storefront-Access-Token': process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN,
//           },
//         }
//       )

//       const cartData = shopifyResponse?.data?.data?.cartCreate
//       if (cartData?.userErrors?.length) {
//         return response.badRequest({
//           code: 400,
//           message: 'Shopify returned validation errors',
//           errors: cartData.userErrors,
//         })
//       }

//       return response.created({
//         code: 201,
//         message: 'Checkout created successfully',
//         checkoutUrl: cartData.cart.checkoutUrl,
//       })
//     } catch (error) {
//       console.error('Checkout error =>', error.response?.data || error.message)
//       return response.internalServerError({
//         code: 500,
//         message: 'Error creating Shopify checkout',
//         error: error.response?.data || error.message,
//       })
//     }
//   } // public async orderCheckout({ request, response }: HttpContext) {
//   //   try {
//   //     const body = request.body()
//   //     const {
//   //       line_items,
//   //       location,
//   //       date,
//   //       time,
//   //       color,
//   //       size,
//   //       frame,
//   //       type,
//   //       registration,
//   //       fileBase64,
//   //     } = body

//   //     // ✅ Validate line item
//   //     const variantId = line_items?.[0]?.variant_id
//   //     if (!variantId) {
//   //       return response.badRequest({
//   //         code: 400,
//   //         message: 'Missing product variant_id',
//   //       })
//   //     }

//   //     let uploadedFileUrl: string | null = null

//   //     // ✅ Upload file if provided
//   //     if (fileBase64) {
//   //       const buffer = Buffer.from(fileBase64, 'base64')

//   //       // 1️⃣ Request staged upload
//   //       const stagedUploadResp = await axios.post(
//   //         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//   //         {
//   //           query: `
//   //             mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
//   //               stagedUploadsCreate(input: $input) {
//   //                 stagedTargets {
//   //                   url
//   //                   resourceUrl
//   //                   parameters {
//   //                     name
//   //                     value
//   //                   }
//   //                 }
//   //                 userErrors {
//   //                   field
//   //                   message
//   //                 }
//   //               }
//   //             }
//   //           `,
//   //           variables: {
//   //             input: [
//   //               {
//   //                 resource: 'FILE',
//   //                 filename: 'custom.png',
//   //                 mimeType: 'image/png',
//   //                 httpMethod: 'POST',
//   //               },
//   //             ],
//   //           },
//   //         },
//   //         {
//   //           headers: {
//   //             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//   //             'Content-Type': 'application/json',
//   //           },
//   //         }
//   //       )

//   //       const stagedTarget = stagedUploadResp.data?.data?.stagedUploadsCreate?.stagedTargets?.[0]
//   //       if (!stagedTarget) {
//   //         return response.badRequest({
//   //           code: 400,
//   //           message: 'Shopify staged upload failed',
//   //           errors: stagedUploadResp.data?.data?.stagedUploadsCreate?.userErrors,
//   //         })
//   //       }

//   //       // 2️⃣ Upload file to S3
//   //       const formData = new FormData()
//   //       for (const p of stagedTarget.parameters) {
//   //         formData.append(p.name, p.value)
//   //       }
//   //       formData.append('file', buffer, {
//   //         filename: 'custom.png',
//   //         contentType: 'image/png',
//   //       })

//   //       await axios.post(stagedTarget.url, formData, {
//   //         headers: formData.getHeaders(),
//   //       })

//   //       // 3️⃣ Register file in Shopify
//   //       const fileResp = await axios.post(
//   //         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//   //         {
//   //           query: `
//   //             mutation fileCreate($files: [FileCreateInput!]!) {
//   //               fileCreate(files: $files) {
//   //                 files {
//   //                   id
//   //                   alt
//   //                   preview {
//   //                     image {
//   //                       url
//   //                     }
//   //                   }
//   //                 }
//   //                 userErrors {
//   //                   field
//   //                   message
//   //                 }
//   //               }
//   //             }
//   //           `,
//   //           variables: {
//   //             files: [
//   //               {
//   //                 alt: 'Custom design file',
//   //                 originalSource: stagedTarget.resourceUrl,
//   //               },
//   //             ],
//   //           },
//   //         },
//   //         {
//   //           headers: {
//   //             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
//   //             'Content-Type': 'application/json',
//   //           },
//   //         }
//   //       )

//   //       const uploadErrors = fileResp.data?.data?.fileCreate?.userErrors || []
//   //       if (uploadErrors.length) {
//   //         console.error('❌ Shopify file upload failed:', uploadErrors)
//   //         return response.badRequest({
//   //           code: 400,
//   //           message: 'Shopify file upload failed',
//   //           errors: uploadErrors,
//   //         })
//   //       }

//   //       uploadedFileUrl = fileResp.data?.data?.fileCreate?.files?.[0]?.preview?.image?.url
//   //     }

//   //     // ✅ Storefront Variant GID
//   //     const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`

//   //     // ✅ Create cart with file URL in attributes
//   //     const graphqlQuery = {
//   //       query: `
//   //         mutation cartCreate($input: CartInput!) {
//   //           cartCreate(input: $input) {
//   //             cart {
//   //               id
//   //               checkoutUrl
//   //             }
//   //             userErrors {
//   //               field
//   //               message
//   //             }
//   //           }
//   //         }
//   //       `,
//   //       variables: {
//   //         input: {
//   //           lines: [
//   //             {
//   //               quantity: line_items?.[0]?.quantity || 1,
//   //               merchandiseId: storefrontVariantId,
//   //               attributes: [
//   //                 { key: 'location', value: location || '' },
//   //                 { key: 'date', value: date || '' },
//   //                 { key: 'time', value: time || '' },
//   //                 { key: 'color', value: color || '' },
//   //                 { key: 'size', value: size || '' },
//   //                 { key: 'registration', value: registration || '' },
//   //                 { key: 'frame', value: frame || '' },
//   //                 { key: 'type', value: type || '' },
//   //                 ...(uploadedFileUrl ? [{ key: 'file_url', value: uploadedFileUrl }] : []),
//   //               ],
//   //             },
//   //           ],
//   //         },
//   //       },
//   //     }

//   //     const shopifyResponse = await axios.post(
//   //       `https://${process.env.SHOPIFY_STORE_DOMAIN}/api/2024-07/graphql.json`,
//   //       graphqlQuery,
//   //       {
//   //         headers: {
//   //           'Content-Type': 'application/json',
//   //           'X-Shopify-Storefront-Access-Token': process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN,
//   //         },
//   //       }
//   //     )

//   //     const cartData = shopifyResponse?.data?.data?.cartCreate

//   //     if (cartData?.userErrors?.length) {
//   //       return response.badRequest({
//   //         code: 400,
//   //         message: 'Shopify returned validation errors',
//   //         errors: cartData.userErrors,
//   //       })
//   //     }

//   //     return response.created({
//   //       code: 201,
//   //       message: 'Checkout created successfully',
//   //       checkoutUrl: cartData.cart.checkoutUrl,
//   //     })
//   //   } catch (error) {
//   //     console.error('Checkout error =>', error.response?.data || error.message || error)
//   //     return response.internalServerError({
//   //       code: 500,
//   //       message: 'Error creating Shopify checkout',
//   //       error: error.response?.data || error.message || error,
//   //     })
//   //   }
//   // }
//   async shopifyOrderPaid({ request, response }: HttpContext) {
//     try {
//       const shopifyOrder = request.body()
//       console.log('✅ Shopify order received:', shopifyOrder.id)

//       // ✅ Check if API key is loaded
//       const GELATO_API_KEY = Env.get('GELATO_API_KEY')
//       if (!GELATO_API_KEY) {
//         console.error('❌ Missing GELATO_API_KEY in environment variables')
//         return response.internalServerError({ message: 'Missing Gelato API key' })
//       }

//       // ✅ Log which URL we’re using
//       const GELATO_URL = 'https://order.gelatoapis.com/v4/orders' // or sandbox if using test key
//       console.log('📦 Sending order to:', GELATO_URL)

//       // ✅ Customer
//       const customer = {
//         firstName: shopifyOrder.customer?.first_name,
//         lastName: shopifyOrder.customer?.last_name,
//         email: shopifyOrder.customer?.email,
//         phone: shopifyOrder.customer?.phone,
//       }

//       // ✅ Shipping
//       const shipping = shopifyOrder.shipping_address
//       const shippingAddress = {
//         companyName: shipping?.company,
//         firstName: shipping?.first_name,
//         lastName: shipping?.last_name,
//         addressLine1: shipping?.address1,
//         city: shipping?.city,
//         postalCode: shipping?.zip,
//         state: shipping?.province_code,
//         country: shipping?.country_code,
//       }

//       // ✅ Product Mapping
//       const productMap: Record<string, string> = {
//         'Custom Poster': '15f2d662-5f56-4691-94ed-adfa0e123c64',
//       }

//       const items = shopifyOrder.line_items.map((item: any, index: number) => {
//         const gelatoUid = productMap[item.title]
//         return {
//           itemReferenceId: `item_${index + 1}`,
//           productUid: gelatoUid,
//           quantity: item.quantity,
//           attributes: {
//             size: item.properties?.find((p: any) => p.name === 'size')?.value || '50x70cm',
//             color: item.properties?.find((p: any) => p.name === 'color')?.value || 'black',
//           },
//           files: [
//             {
//               url:
//                 item.properties?.find((p: any) => p.name === 'file_url')?.value ||
//                 'https://via.placeholder.com/500.pdf',
//             },
//           ],
//         }
//       })

//       const gelatoPayload = {
//         orderType: 'order',
//         orderReferenceId: `shopify_${shopifyOrder.id}`,
//         currency: shopifyOrder.currency || 'USD',
//         customer,
//         shippingAddress,
//         items,
//       }

//       console.log('📦 Gelato payload:', JSON.stringify(gelatoPayload, null, 2))

//       // ✅ Send to Gelato
//       const gelatoResponse = await axios.post(GELATO_URL, gelatoPayload, {
//         headers: {
//           'X-API-KEY': GELATO_API_KEY,
//           'Content-Type': 'application/json',
//         },
//       })

//       console.log('✅ Gelato order created:', gelatoResponse.data)

//       return response.ok({
//         message: 'Order sent to Gelato',
//         gelatoOrder: gelatoResponse.data,
//       })
//     } catch (error) {
//       console.error('❌ Gelato order error:', error.response?.data || error.message)
//       return response.internalServerError({
//         message: 'Failed to send order to Gelato',
//         error: error.response?.data || error.message,
//       })
//     }
//   }

//   // async shopifyOrderPaid({ request, response }: HttpContext) {
//   //   try {
//   //     const shopifyOrder = request.body()
//   //     console.log('✅ Shopify order received:', shopifyOrder.id)

//   //     // ✅ Customer
//   //     const customer = {
//   //       firstName: shopifyOrder.customer?.first_name,
//   //       lastName: shopifyOrder.customer?.last_name,
//   //       email: shopifyOrder.customer?.email,
//   //       phone: shopifyOrder.customer?.phone,
//   //     }

//   //     // ✅ Shipping
//   //     const shipping = shopifyOrder.shipping_address
//   //     const shippingAddress = {
//   //       companyName: shipping?.company,
//   //       firstName: shipping?.first_name,
//   //       lastName: shipping?.last_name,
//   //       addressLine1: shipping?.address1,
//   //       city: shipping?.city,
//   //       postalCode: shipping?.zip,
//   //       state: shipping?.province_code,
//   //       country: shipping?.country_code,
//   //     }

//   //     // ✅ Map Shopify products → Gelato
//   //     const productMap: Record<string, string> = {
//   //       'Custom Poster': '15f2d662-5f56-4691-94ed-adfa0e123c64', // Shopify title → Gelato productUid
//   //     }

//   //     const items = shopifyOrder.line_items.map((item: any, index: number) => {
//   //       const gelatoUid = productMap[item.title]

//   //       return {
//   //         itemReferenceId: `item_${index + 1}`, // ✅ Required
//   //         productUid: gelatoUid,
//   //         quantity: item.quantity, // ✅ Must be "quantity" not "copies"
//   //         attributes: {
//   //           size: item.properties?.find((p: any) => p.name === 'size')?.value || '50x70cm',
//   //           color: item.properties?.find((p: any) => p.name === 'color')?.value || 'black',
//   //         },
//   //         files: [
//   //           {
//   //             url:
//   //               item.properties?.find((p: any) => p.name === 'file_url')?.value ||
//   //               'https://via.placeholder.com/500.pdf',
//   //           },
//   //         ],
//   //       }
//   //     })

//   //     const gelatoPayload = {
//   //       orderType: 'order',
//   //       orderReferenceId: `shopify_${shopifyOrder.id}`,
//   //       currency: shopifyOrder.currency || 'USD', // ✅ Required by Gelato
//   //       customer,
//   //       shippingAddress,
//   //       items,
//   //     }

//   //     // ✅ Send to Gelato
//   //     const gelatoResponse = await axios.post(
//   //       'https://order.gelatoapis.com/v4/orders',
//   //       gelatoPayload,
//   //       {
//   //         headers: {
//   //           'X-API-KEY': process.env.GELATO_API_KEY,
//   //           'Content-Type': 'application/json',
//   //         },
//   //       }
//   //     )

//   //     return response.ok({
//   //       message: 'Order sent to Gelato',
//   //       gelatoOrder: gelatoResponse.data,
//   //     })
//   //   } catch (error) {
//   //     console.error('❌ Gelato order error:', error.response?.data || error.message)
//   //     return response.internalServerError({
//   //       message: 'Failed to send order to Gelato',
//   //       error: error.response?.data || error.message,
//   //     })
//   //   }
//   // }

//   async orderCancel({ request, response }: HttpContext): Promise<void> {
//     try {
//       const orderNumber = request.param('id') // Keep it as string

//       if (!orderNumber) {
//         return response.badRequest({
//           code: 400,
//           message: 'Order ID is required',
//         })
//       }

//       // Use string in where clause
//       const order = await Booking.query().where('order_number', orderNumber).first()

//       console.log('order :>> ', order)

//       if (!order) {
//         return response.notFound({
//           code: 404,
//           message: 'Order not found',
//         })
//       }

//       if (order.status === 'canceled') {
//         return response.badRequest({
//           code: 400,
//           message: 'Consultation is already canceled',
//         })
//       }

//       const orderId = order.order_id
//       console.log('order_id :>> ', orderId)

//       if (!orderId) {
//         return response.badRequest({
//           code: 400,
//           message: 'Order ID not found in consultation',
//         })
//       }
//       try {
//         const cancelEndpoint = `/admin/api/2025-04/orders/${orderId}/cancel.json`
//         await usePost(cancelEndpoint, {})
//       } catch (shopifyError) {
//         console.error('Error canceling Shopify order:', shopifyError)
//         return response.internalServerError({
//           code: 500,
//           message: 'Failed to cancel order in Shopify.',
//           error: shopifyError?.response?.data || shopifyError.toString(),
//         })
//       }
//       order.status = 'canceled'
//       await order.save()

//       return response.ok({
//         code: 200,
//         message: 'Consultation and Shopify order canceled successfully',
//         result: order,
//       })
//     } catch (error) {
//       console.error(error)
//       return response.internalServerError({
//         code: 500,
//         message: 'An error occurred while canceling the consultation.',
//       })
//     }
//   }
// }
import { HttpContext } from '@adonisjs/core/http'
// import type { BookingType } from '#types/index'
// import { sendEmailNotifications } from '#utils/sendMail/mail_sender'
import axios from 'axios'
// import Booking from '#models/booking'
// import { createBookingValidator } from '#validators/booking_validators'
// import HttpCodes from '../enums/http_codes.js'
// import { usePost } from '../helper/use_axios.js'
import fs from 'node:fs'
// import path from 'node:path'
import FormData from 'form-data'
// import mime from 'mime-types'
// import Mail from '@adonisjs/mail/services/main'
import Env from '#start/env'
// function getMimeType(fileName: string): string {
//   const ext = path.extname(fileName).toLowerCase()
//   switch (ext) {
//     case '.png':
//       return 'image/png'
//     case '.jpg':
//     case '.jpeg':
//       return 'image/jpeg'
//     case '.gif':
//       return 'image/gif'
//     case '.pdf':
//       return 'application/pdf'
//     default:
//       return 'application/octet-stream'
//   }
// }

export default class BookingController {
  async orderCheckout({ request, response }: HttpContext) {
    try {
      console.log('🛒 Received Checkout Request')

      // Parse JSON "data" field from multipart form
      const rawData = request.input('data')
      const parsedBody = rawData ? JSON.parse(rawData) : {}
      console.log('✅ Parsed Body:', parsedBody)

      // Validate line_items
      if (
        !parsedBody.line_items ||
        !Array.isArray(parsedBody.line_items) ||
        parsedBody.line_items.length === 0
      ) {
        return response.badRequest({ message: 'Missing or invalid line_items' })
      }

      // Get uploaded image
      const imageFile = request.file('image')
      if (!imageFile) {
        return response.badRequest({ message: 'No image uploaded' })
      }

      console.log(`🖼 Image File: ${imageFile.clientName}`)

      const filePath = imageFile.tmpPath!
      const mimeType = imageFile.type === 'image' ? `image/${imageFile.subtype}` : imageFile.type

      // Step 1: Upload image to Shopify
      console.log('🧠 Step 1: Uploading image to Shopify...')

      const stagedUploadMutation = `
      mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets {
            url
            resourceUrl
            parameters { name value }
          }
          userErrors { field message }
        }
      }
    `

      const stagedInput = [
        {
          resource: 'IMAGE',
          filename: imageFile.clientName,
          mimeType,
          fileSize: (imageFile.size || 0).toString(),
          httpMethod: 'POST',
        },
      ]

      const stagedResponse = await axios.post(
        `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
        { query: stagedUploadMutation, variables: { input: stagedInput } },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN!,
          },
        }
      )

      const stagedData = stagedResponse.data?.data?.stagedUploadsCreate
      if (!stagedData || stagedData.userErrors?.length) {
        throw new Error('Shopify staged upload failed')
      }

      const stagedTarget = stagedData.stagedTargets?.[0]
      if (!stagedTarget) {
        throw new Error('No stagedTargets returned from Shopify')
      }

      // Upload file
      const uploadForm = new FormData()
      for (const param of stagedTarget.parameters || []) {
        uploadForm.append(param.name, param.value)
      }
      uploadForm.append('file', fs.createReadStream(filePath))

      await axios.post(stagedTarget.url, uploadForm, {
        headers: { ...uploadForm.getHeaders() },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      })

      const uploadedImageUrl = stagedTarget.resourceUrl
      console.log('🖼 Uploaded Image URL:', uploadedImageUrl)

      // Step 2: Create DRAFT ORDER instead of cart (this preserves properties)
      console.log('🧠 Step 2: Creating Draft Order...')

      const draftOrderQuery = `
      mutation draftOrderCreate($input: DraftOrderInput!) {
        draftOrderCreate(input: $input) {
          draftOrder {
            id
            invoiceUrl
            order {
              id
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `

      // Prepare line items with properties for draft order
      const lineItems = parsedBody.line_items.map((item: any) => {
        return {
          variantId: `gid://shopify/ProductVariant/${item.variant_id}`,
          quantity: item.quantity || 1,
          customAttributes: [
            { key: 'image_url', value: uploadedImageUrl },
            { key: 'location', value: parsedBody.location || '' },
            { key: 'date', value: parsedBody.date || '' },
            { key: 'time', value: parsedBody.time || '' },
            { key: 'color', value: parsedBody.color || '' },
            { key: 'size', value: parsedBody.size || '' },
            { key: 'frame', value: parsedBody.frame || '' },
            { key: 'type', value: parsedBody.type || '' },
            { key: 'registration', value: parsedBody.registration || '' },
          ],
        }
      })

      const draftOrderInput = {
        input: {
          lineItems,
          email: parsedBody.customer_email || 'customer@example.com',
          shippingAddress: {
            firstName: parsedBody.shipping_first_name || 'Customer',
            lastName: parsedBody.shipping_last_name || 'Name',
            address1: parsedBody.shipping_address1 || '',
            city: parsedBody.shipping_city || '',
            province: parsedBody.shipping_province || '',
            country: parsedBody.shipping_country || '',
            zip: parsedBody.shipping_zip || '',
          },
          // Add note with image URL as backup
          note: `Custom Image: ${uploadedImageUrl}`,
          tags: ['custom-print-order'],
        },
      }

      const draftOrderResponse = await axios.post(
        `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
        {
          query: draftOrderQuery,
          variables: draftOrderInput,
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN!,
          },
        }
      )

      console.log('🧠 Draft Order Response:', JSON.stringify(draftOrderResponse.data, null, 2))

      const draftOrderData = draftOrderResponse.data?.data?.draftOrderCreate
      if (!draftOrderData || draftOrderData.userErrors?.length) {
        console.error('❌ Draft order errors:', draftOrderData?.userErrors)
        throw new Error('Draft order creation failed')
      }

      const checkoutUrl = draftOrderData.draftOrder?.invoiceUrl
      if (!checkoutUrl) {
        throw new Error('No invoice URL returned from draft order')
      }

      console.log('✅ Draft Order created successfully')
      console.log('🔗 Invoice URL:', checkoutUrl)

      return response.created({
        code: 201,
        message: 'Draft order created successfully',
        checkoutUrl,
        uploadedImageUrl,
        draftOrderId: draftOrderData.draftOrder?.id,
      })
    } catch (error) {
      console.error('❌ Checkout error =>', error.message)
      return response.internalServerError({ error: error.message })
    }
  }
  // async shopifyOrderPaid({ request, response }: HttpContext) {
  //   try {
  //     const shopifyOrder = request.body()
  //     console.log('✅ Shopify order received:', shopifyOrder.id)

  //     const GELATO_API_KEY = Env.get('GELATO_API_KEY')
  //     if (!GELATO_API_KEY) {
  //       return response.internalServerError({ message: '❌ Missing Gelato API key' })
  //     }

  //     // 🚀 Use production endpoints
  //     const GELATO_ORDER_URL = 'https://order.gelatoapis.com/v4/orders'
  //     const GELATO_PRODUCTS_URL = 'https://product.gelatoapis.com/v3/products'

  //     // ✅ Fetch product list once
  //     let gelatoProducts: any[] = []
  //     try {
  //       const productRes = await axios.get(GELATO_PRODUCTS_URL, {
  //         headers: {
  //           'Authorization': `Bearer ${GELATO_API_KEY}`,
  //           'Content-Type': 'application/json',
  //         },
  //       })
  //       gelatoProducts = productRes.data.items || productRes.data.products || []
  //       console.log(`✅ Loaded ${gelatoProducts.length} Gelato products`)
  //     } catch (err) {
  //       console.error('❌ Failed to fetch Gelato products:', err.response?.data || err.message)
  //       return response.internalServerError({ message: 'Failed to fetch Gelato catalog' })
  //     }

  //     // 🧠 Find Gelato UID by title
  //     function findGelatoUidByTitle(title: string) {
  //       const match = gelatoProducts.find((p: any) =>
  //         title.toLowerCase().includes(p.name?.toLowerCase())
  //       )
  //       return match ? match.uid : null
  //     }

  //     const customer = {
  //       firstName: shopifyOrder.customer?.first_name || '',
  //       lastName: shopifyOrder.customer?.last_name || '',
  //       email: shopifyOrder.customer?.email || '',
  //       phone: shopifyOrder.customer?.phone || '',
  //     }

  //     const shipping = shopifyOrder.shipping_address
  //     const shippingAddress = {
  //       companyName: shipping?.company || '',
  //       firstName: shipping?.first_name || '',
  //       lastName: shipping?.last_name || '',
  //       addressLine1: shipping?.address1 || '',
  //       addressLine2: shipping?.address2 || '',
  //       city: shipping?.city || '',
  //       postalCode: shipping?.zip || '',
  //       stateCode: shipping?.province_code || '',
  //       countryCode: shipping?.country_code || '',
  //     }

  //     const items: any[] = []
  //     for (const [index, item] of (shopifyOrder.line_items || []).entries()) {
  //       console.log('🧾 Line Item Debug:', {
  //         title: item.title,
  //         quantity: item.quantity,
  //       })

  //       const gelatoUid = findGelatoUidByTitle(item.title)
  //       if (!gelatoUid) {
  //         console.warn(`⚠️ Skipping "${item.title}" — no Gelato match found`)
  //         continue
  //       }

  //       const fileUrl =
  //         item.properties?.find((p: any) =>
  //           ['image', 'file', 'file_url'].includes(p.name?.toLowerCase())
  //         )?.value ||
  //         item.image?.src ||
  //         'https://via.placeholder.com/500.png'

  //       items.push({
  //         itemReferenceId: `item_${index + 1}`,
  //         productUid: gelatoUid,
  //         quantity: item.quantity,
  //         files: [{ url: fileUrl }],
  //       })
  //     }

  //     if (!items.length) {
  //       console.error('❌ No valid Gelato items found.')
  //       return response.badRequest({ message: 'No matching Gelato products found' })
  //     }

  //     const gelatoPayload = {
  //       orderType: 'order',
  //       orderReferenceId: `shopify_${shopifyOrder.id}`,
  //       currency: shopifyOrder.currency || 'USD',
  //       customer,
  //       shippingAddress,
  //       items,
  //       metadata: {
  //         shopify_order_id: shopifyOrder.id,
  //         shopify_order_name: shopifyOrder.name,
  //       },
  //     }

  //     console.log('📦 Final Gelato Payload:', JSON.stringify(gelatoPayload, null, 2))

  //     const gelatoResponse = await axios.post(GELATO_ORDER_URL, gelatoPayload, {
  //       headers: {
  //         'Authorization': `Bearer ${GELATO_API_KEY}`,
  //         'Content-Type': 'application/json',
  //       },
  //     })

  //     console.log('✅ Gelato Order Created:', gelatoResponse.data)
  //     return response.ok({
  //       message: 'Order sent to Gelato successfully',
  //       gelatoOrder: gelatoResponse.data,
  //     })
  //   } catch (error) {
  //     console.error('❌ Gelato Order Error:', error.response?.data || error.message)
  //     return response.internalServerError({
  //       message: 'Failed to send order to Gelato',
  //       error: error.response?.data || error.message,
  //     })
  //   }
  // }
  async shopifyOrderPaid({ request, response }: HttpContext) {
    let shopifyOrder: any

    try {
      shopifyOrder = request.body()
      console.log('✅ Shopify order received:', shopifyOrder?.id)

      // Validate webhook payload
      if (!shopifyOrder || !shopifyOrder.id) {
        console.error('❌ Invalid Shopify order payload')
        return response.badRequest({ message: 'Invalid order payload' })
      }

      // Only process paid orders
      if (shopifyOrder.financial_status !== 'paid') {
        console.log(`⏭️ Order status: ${shopifyOrder.financial_status}, skipping processing`)
        return response.ok({
          message: `Order not paid (${shopifyOrder.financial_status})`,
          orderId: shopifyOrder.id,
        })
      }

      const GELATO_API_KEY = Env.get('GELATO_API_KEY')
      if (!GELATO_API_KEY) {
        console.error('❌ Missing Gelato API key')
        return response.internalServerError({ message: 'Missing Gelato API key' })
      }

      console.log('🔑 Gelato API Key found')
      const GELATO_ORDER_URL = 'https://order.gelatoapis.com/v4/orders'

      // Fetch available Gelato products
      console.log('🔍 Fetching available Gelato products...')
      let availableProducts: any[] = []
      let productMappings: Record<string, string> = {}

      try {
        const productsResponse = await axios.get('https://product.gelatoapis.com/v3/products', {
          headers: {
            'X-API-KEY': GELATO_API_KEY,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        })

        availableProducts = productsResponse.data.products || []
        console.log(`✅ Found ${availableProducts.length} available Gelato products`)

        // FIX: Properly extract product names and UIDs
        availableProducts.forEach((product: any) => {
          // Debug the product structure to find the correct property name
          if (!product.name && !product.productName) {
            console.log('🔍 Product structure:', Object.keys(product))
          }

          const productName = product.name || product.productName || 'Unnamed Product'
          const productUid = product.productUid || product.uid

          if (productName && productUid) {
            console.log(`   📦 ${productName}: ${productUid}`)
            productMappings[productName] = productUid
          } else {
            console.log(`   ⚠️ Skipping product with missing name or UID:`, product)
          }
        })
      } catch (error: any) {
        console.error('❌ Failed to fetch Gelato products:', error.message)
        // Continue with empty mappings
      }

      console.log('📋 Available product mappings:', productMappings)

      // Function to find the best matching product
      const findGelatoProduct = (shopifyItem: any): string | null => {
        const itemTitle = shopifyItem.title?.trim()

        // Strategy 1: Exact match
        if (productMappings[itemTitle]) {
          console.log(`✅ Exact match found: "${itemTitle}" -> ${productMappings[itemTitle]}`)
          return productMappings[itemTitle]
        }

        // Strategy 2: Use first available product as fallback
        const firstProductUid = Object.values(productMappings)[0]
        if (firstProductUid) {
          console.log(
            `⚠️ No exact match for "${itemTitle}", using first available product: ${firstProductUid}`
          )
          return firstProductUid
        }

        console.log(`❌ No Gelato mapping found for: "${itemTitle}"`)
        return null
      }

      const findImageUrl = async (item: any): Promise<string | null> => {
        console.log(`🖼️ Finding image for: "${item.title}"`)

        // Check line item properties for custom image
        if (item.properties && item.properties.length > 0) {
          console.log('🔍 Checking line item properties...')
          const imageProperty = item.properties.find((p: any) =>
            ['image', 'file', 'file_url', 'image_url', 'uploaded_image'].includes(
              p.name?.toLowerCase()
            )
          )
          if (imageProperty?.value) {
            console.log(`✅ Found image in properties: ${imageProperty.value}`)
            return imageProperty.value
          }
        }

        console.warn(`⚠️ No custom image found for "${item.title}". Using placeholder.`)
        return `https://via.placeholder.com/800x600/4A90E2/FFFFFF?text=${encodeURIComponent(item.title)}`
      }

      // Prepare customer data
      const customer = {
        firstName: (
          shopifyOrder.customer?.first_name ||
          shopifyOrder.billing_address?.first_name ||
          'Customer'
        ).substring(0, 100),
        lastName: (
          shopifyOrder.customer?.last_name ||
          shopifyOrder.billing_address?.last_name ||
          'Unknown'
        ).substring(0, 100),
        email: (
          shopifyOrder.customer?.email ||
          shopifyOrder.billing_address?.email ||
          shopifyOrder.email ||
          'no-email@example.com'
        ).substring(0, 254),
        phone: (
          shopifyOrder.customer?.phone ||
          shopifyOrder.billing_address?.phone ||
          ''
        ).substring(0, 20),
      }

      console.log('👤 Customer:', customer.email)

      // Use shipping address or fallback to billing address
      const address = shopifyOrder.shipping_address || shopifyOrder.billing_address
      if (!address) {
        console.error('❌ No shipping or billing address found')
        return response.badRequest({ message: 'No address found in order' })
      }

      const shippingAddress = {
        companyName: (address?.company || '').substring(0, 100),
        firstName: (address?.first_name || '').substring(0, 100),
        lastName: (address?.last_name || '').substring(0, 100),
        addressLine1: (address?.address1 || '').substring(0, 200),
        addressLine2: (address?.address2 || '').substring(0, 200),
        city: (address?.city || '').substring(0, 100),
        postalCode: (address?.zip || address?.postal_code || '').substring(0, 20),
        stateCode: (address?.province_code || address?.state_code || '').substring(0, 10),
        countryCode: (address?.country_code || '').substring(0, 2).toUpperCase(),
      }

      console.log('🏠 Shipping to:', `${shippingAddress.city}, ${shippingAddress.countryCode}`)

      // Validate required address fields
      if (
        !shippingAddress.addressLine1 ||
        !shippingAddress.city ||
        !shippingAddress.postalCode ||
        !shippingAddress.countryCode
      ) {
        console.error('❌ Incomplete shipping address')
        return response.badRequest({
          message: 'Incomplete shipping address',
          address: shippingAddress,
        })
      }

      const items: any[] = []
      let skippedItems: string[] = []

      // Check if there are any line items
      if (!shopifyOrder.line_items || shopifyOrder.line_items.length === 0) {
        console.error('❌ No line items found in order')
        return response.badRequest({ message: 'No line items in order' })
      }

      console.log(`📦 Processing ${shopifyOrder.line_items.length} line item(s)`)

      // Process each line item
      for (const [index, item] of shopifyOrder.line_items.entries()) {
        console.log(`\n--- Processing: ${item.title} (${item.quantity}x) ---`)

        const gelatoUid = findGelatoProduct(item)
        if (!gelatoUid) {
          const skipReason = `${item.title} (no Gelato mapping)`
          console.warn(`⚠️ ${skipReason}`)
          skippedItems.push(skipReason)
          continue
        }

        const fileUrl = await findImageUrl(item)
        if (!fileUrl) {
          const skipReason = `${item.title} (no image found)`
          console.warn(`⚠️ ${skipReason}`)
          skippedItems.push(skipReason)
          continue
        }

        // Prepare item options from properties
        const options: any = {}
        if (item.properties && item.properties.length > 0) {
          item.properties.forEach((prop: any) => {
            if (
              !['image', 'file', 'file_url', 'image_url', 'uploaded_image'].includes(
                prop.name?.toLowerCase()
              )
            ) {
              const cleanKey = prop.name
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '_')
                .substring(0, 50)
              const cleanValue = String(prop.value || '').substring(0, 100)
              if (cleanKey && cleanValue) {
                options[cleanKey] = cleanValue
              }
            }
          })
        }

        items.push({
          itemReferenceId: `shopify_${shopifyOrder.id}_item_${index + 1}`.substring(0, 100),
          productUid: gelatoUid,
          quantity: Math.max(1, Math.min(item.quantity || 1, 100)),
          files: [{ url: fileUrl }],
          ...(Object.keys(options).length > 0 && { options }),
        })

        console.log(`✅ Added to Gelato: ${item.quantity}x ${item.title}`)
        console.log(`   Product UID: ${gelatoUid}`)
      }

      if (items.length === 0) {
        console.error('❌ No valid items found for Gelato')
        return response.badRequest({
          message: 'No items could be processed for Gelato',
          skippedItems,
          orderId: shopifyOrder.id,
        })
      }

      console.log(`\n📊 Processing complete: ${items.length} items ready for Gelato`)

      // Prepare Gelato payload
      const gelatoPayload = {
        orderType: 'order',
        orderReferenceId: `shopify_${shopifyOrder.id}`.substring(0, 100),
        currency: (shopifyOrder.currency || 'USD').substring(0, 3).toUpperCase(),
        customer,
        shippingAddress,
        items,
        metadata: {
          shopify_order_id: String(shopifyOrder.id).substring(0, 50),
          shopify_order_name: (shopifyOrder.name || '').substring(0, 50),
          shopify_order_number: String(shopifyOrder.order_number || '').substring(0, 50),
          shopify_customer_id: String(shopifyOrder.customer?.id || '').substring(0, 50),
        },
      }

      console.log('🚀 Sending to Gelato...')

      // Send real request to Gelato
      try {
        const gelatoResponse = await axios.post(GELATO_ORDER_URL, gelatoPayload, {
          headers: {
            'X-API-KEY': GELATO_API_KEY,
            'Content-Type': 'application/json',
          },
          timeout: 15000,
        })

        console.log('✅ Gelato Order Created Successfully!', {
          gelatoOrderId: gelatoResponse.data.order?.id,
          status: gelatoResponse.data.order?.status,
        })

        return response.ok({
          message: 'Order sent to Gelato successfully',
          gelatoOrderId: gelatoResponse.data.order?.id,
          shopifyOrderId: shopifyOrder.id,
          processedItems: items.length,
          skippedItems: skippedItems.length > 0 ? skippedItems : undefined,
        })
      } catch (gelatoError: any) {
        console.error('❌ Gelato API call failed:')
        console.error('Status:', gelatoError.response?.status)
        console.error('Error:', gelatoError.response?.data?.message || gelatoError.message)

        // SPECIFIC HANDLING FOR COMPANY INFORMATION ERROR
        if (gelatoError.response?.data?.message?.includes('company information')) {
          console.error(
            '🚨 ACTION REQUIRED: Please complete your company information in the Gelato portal!'
          )
          console.error('   Go to: https://dashboard.gelato.com/ and complete your company setup.')

          return response.internalServerError({
            message: 'Gelato account setup required',
            error: 'Please complete company information in Gelato portal',
            instructions:
              'Login to https://dashboard.gelato.com/ and complete your company information in account settings',
            orderId: shopifyOrder.id,
          })
        }

        return response.internalServerError({
          message: 'Failed to send order to Gelato',
          error: gelatoError.response?.data?.message || gelatoError.message,
          details: gelatoError.response?.data?.details,
          orderId: shopifyOrder.id,
        })
      }
    } catch (error: any) {
      console.error('❌ Gelato Order Error:', error.message)
      console.error('Stack trace:', error.stack)
      return response.internalServerError({
        message: 'Failed to process order',
        error: error.message,
        orderId: shopifyOrder?.id,
      })
    }
  }
}
