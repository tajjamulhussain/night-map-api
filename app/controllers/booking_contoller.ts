import { HttpContext } from '@adonisjs/core/http'
import axios from 'axios'
import fs, { promises as fsPromises } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import FormData from 'form-data'
import Env from '#start/env'

type DeferredImageUploadPayload = {
  draftOrderId: string
  tempFilePath: string
  mimeType: string
  originalName: string
  fileSize: number
  delayMs?: number
}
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

      const persistedImage = await this.persistTempImage(imageFile)
      console.log('⏳ Deferred image upload scheduled')

      // Step 2: Create DRAFT ORDER without image_url in custom attributes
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

      // Prepare line items WITHOUT image_url in custom attributes
      const lineItems = parsedBody.line_items.map((item: any) => {
        return {
          variantId: `gid://shopify/ProductVariant/${item.variant_id}`,
          quantity: item.quantity || 1,
          customAttributes: [
            // Only include non-image attributes that you want to show on checkout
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
          email: parsedBody.customer_email || '',
          shippingAddress: {
            firstName: parsedBody.shipping_first_name || '',
            lastName: parsedBody.shipping_last_name || '',
            address1: parsedBody.shipping_address1 || '',
            city: parsedBody.shipping_city || '',
            province: parsedBody.shipping_province || '',
            country: parsedBody.shipping_country || '',
            zip: parsedBody.shipping_zip || '',
          },
          // Mark as pending so we can update it once the delayed upload finishes
          note: 'CUSTOM_IMAGE_PENDING',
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

      const draftOrderId = draftOrderData.draftOrder?.id
      if (draftOrderId) {
        this.scheduleImageUpload({
          draftOrderId,
          tempFilePath: persistedImage.tempFilePath,
          mimeType: persistedImage.mimeType,
          originalName: persistedImage.originalName,
          fileSize: persistedImage.fileSize,
          delayMs: 10_000,
        })
      } else {
        await fsPromises.unlink(persistedImage.tempFilePath).catch(() => {})
      }

      return response.created({
        code: 201,
        message: 'Draft order created successfully',
        checkoutUrl,
        draftOrderId,
        imageUploadStatus: draftOrderId ? 'scheduled' : 'skipped',
      })
    } catch (error) {
      console.error('❌ Checkout error =>', error.message)
      return response.internalServerError({ error: error.message })
    }
  }

  private async persistTempImage(imageFile: any) {
    if (!imageFile.tmpPath) {
      throw new Error('Unable to access image temporary path')
    }

    const tempDir = path.join(os.tmpdir(), 'night-map-deferred-images')
    await fsPromises.mkdir(tempDir, { recursive: true })

    const persistedFileName = `${Date.now()}-${randomUUID()}-${imageFile.clientName}`
    const tempFilePath = path.join(tempDir, persistedFileName)
    await fsPromises.copyFile(imageFile.tmpPath, tempFilePath)

    const mimeType = imageFile.type === 'image' ? `image/${imageFile.subtype}` : imageFile.type
    const persistedStats = await fsPromises.stat(tempFilePath)
    const fileSize = imageFile.size || persistedStats.size || 0

    return {
      tempFilePath,
      mimeType,
      originalName: imageFile.clientName,
      fileSize,
    }
  }

  private scheduleImageUpload(payload: DeferredImageUploadPayload) {
    const delayMs = payload.delayMs ?? 10_000
    console.log(
      `⏳ Scheduling image upload for draft order ${payload.draftOrderId} in ${delayMs}ms`
    )

    setTimeout(() => {
      this.uploadImageAndAttachToDraftOrder(payload).catch((error: any) => {
        console.error('❌ Deferred image upload failed', error.message)
      })
    }, delayMs)
  }

  private async uploadImageAndAttachToDraftOrder(payload: DeferredImageUploadPayload) {
    const { draftOrderId, tempFilePath } = payload

    try {
      const uploadedImageUrl = await this.uploadImageToShopify(payload)
      await this.updateDraftOrderNote(draftOrderId, uploadedImageUrl)
      console.log(`✅ Deferred image upload complete for draft order ${draftOrderId}`)
    } catch (error: any) {
      console.error(`❌ Failed deferred upload for draft order ${draftOrderId}`, error.message)
    } finally {
      await fsPromises.unlink(tempFilePath).catch(() => {})
    }
  }

  private async uploadImageToShopify({
    tempFilePath,
    mimeType,
    originalName,
    fileSize,
  }: DeferredImageUploadPayload) {
    console.log('🧠 Uploading deferred image to Shopify...')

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
        filename: originalName,
        mimeType,
        fileSize: fileSize.toString(),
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

    const uploadForm = new FormData()
    for (const param of stagedTarget.parameters || []) {
      uploadForm.append(param.name, param.value)
    }
    uploadForm.append('file', fs.createReadStream(tempFilePath))

    await axios.post(stagedTarget.url, uploadForm, {
      headers: { ...uploadForm.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    })

    return stagedTarget.resourceUrl as string
  }

  private async updateDraftOrderNote(draftOrderId: string, uploadedImageUrl: string) {
    const draftOrderUpdateMutation = `
      mutation draftOrderUpdate($id: ID!, $input: DraftOrderInput!) {
        draftOrderUpdate(id: $id, input: $input) {
          draftOrder { id }
          userErrors { field message }
        }
      }
    `

    const updateResponse = await axios.post(
      `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
      {
        query: draftOrderUpdateMutation,
        variables: {
          id: draftOrderId,
          input: {
            note: `CUSTOM_IMAGE_URL:${uploadedImageUrl}`,
          },
        },
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN!,
        },
      }
    )

    const updateData = updateResponse.data?.data?.draftOrderUpdate
    if (!updateData || updateData.userErrors?.length) {
      console.error('❌ Failed to update draft order note', updateData?.userErrors)
      throw new Error('Draft order update failed')
    }
  }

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
          const productName = product.name || product.productName || 'Unnamed Product'
          const productUid = product.productUid || product.uid

          if (productName && productUid) {
            productMappings[productName] = productUid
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

      const findImageUrl = async (item: any, orderNote: string): Promise<string | null> => {
        console.log(`🖼️ Finding image for: "${item.title}"`)

        // Method 1: Check order note for custom image URL
        if (orderNote) {
          const imageUrlMatch = orderNote.match(/CUSTOM_IMAGE_URL:(https?:\/\/[^\s]+)/)
          if (imageUrlMatch && imageUrlMatch[1]) {
            console.log(`✅ Found image in order note: ${imageUrlMatch[1]}`)
            return imageUrlMatch[1]
          }
        }

        // Method 2: Check line item properties as fallback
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

        // Pass order note to findImageUrl function
        const fileUrl = await findImageUrl(item, shopifyOrder.note || '')
        if (!fileUrl) {
          const skipReason = `${item.title} (no image found)`
          console.warn(`⚠️ ${skipReason}`)
          skippedItems.push(skipReason)
          continue
        }

        // Prepare item options from properties (excluding image-related properties)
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

// export default class BookingController {
//   async orderCheckout({ request, response }: HttpContext) {
//     try {
//       console.log('🛒 Received Checkout Request')

//       // Parse JSON "data" field from multipart form
//       const rawData = request.input('data')
//       const parsedBody = rawData ? JSON.parse(rawData) : {}
//       console.log('✅ Parsed Body:', parsedBody)

//       // Validate line_items
//       if (
//         !parsedBody.line_items ||
//         !Array.isArray(parsedBody.line_items) ||
//         parsedBody.line_items.length === 0
//       ) {
//         return response.badRequest({ message: 'Missing or invalid line_items' })
//       }

//       // Get uploaded image
//       const imageFile = request.file('image')
//       if (!imageFile) {
//         return response.badRequest({ message: 'No image uploaded' })
//       }

//       console.log(`🖼 Image File: ${imageFile.clientName}`)

//       const filePath = imageFile.tmpPath!
//       const mimeType = imageFile.type === 'image' ? `image/${imageFile.subtype}` : imageFile.type

//       // Step 1: Upload image to Shopify
//       console.log('🧠 Step 1: Uploading image to Shopify...')

//       const stagedUploadMutation = `
//       mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
//         stagedUploadsCreate(input: $input) {
//           stagedTargets {
//             url
//             resourceUrl
//             parameters { name value }
//           }
//           userErrors { field message }
//         }
//       }
//     `

//       const stagedInput = [
//         {
//           resource: 'IMAGE',
//           filename: imageFile.clientName,
//           mimeType,
//           fileSize: (imageFile.size || 0).toString(),
//           httpMethod: 'POST',
//         },
//       ]

//       const stagedResponse = await axios.post(
//         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//         { query: stagedUploadMutation, variables: { input: stagedInput } },
//         {
//           headers: {
//             'Content-Type': 'application/json',
//             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN!,
//           },
//         }
//       )

//       const stagedData = stagedResponse.data?.data?.stagedUploadsCreate
//       if (!stagedData || stagedData.userErrors?.length) {
//         throw new Error('Shopify staged upload failed')
//       }

//       const stagedTarget = stagedData.stagedTargets?.[0]
//       if (!stagedTarget) {
//         throw new Error('No stagedTargets returned from Shopify')
//       }

//       // Upload file
//       const uploadForm = new FormData()
//       for (const param of stagedTarget.parameters || []) {
//         uploadForm.append(param.name, param.value)
//       }
//       uploadForm.append('file', fs.createReadStream(filePath))

//       await axios.post(stagedTarget.url, uploadForm, {
//         headers: { ...uploadForm.getHeaders() },
//         maxContentLength: Infinity,
//         maxBodyLength: Infinity,
//       })

//       const uploadedImageUrl = stagedTarget.resourceUrl
//       console.log('🖼 Uploaded Image URL:', uploadedImageUrl)

//       // Step 2: Create DRAFT ORDER instead of cart (this preserves properties)
//       console.log('🧠 Step 2: Creating Draft Order...')

//       const draftOrderQuery = `
//       mutation draftOrderCreate($input: DraftOrderInput!) {
//         draftOrderCreate(input: $input) {
//           draftOrder {
//             id
//             invoiceUrl
//             order {
//               id
//             }
//           }
//           userErrors {
//             field
//             message
//           }
//         }
//       }
//     `

//       // Prepare line items with properties for draft order
//       const lineItems = parsedBody.line_items.map((item: any) => {
//         return {
//           variantId: `gid://shopify/ProductVariant/${item.variant_id}`,
//           quantity: item.quantity || 1,
//           customAttributes: [
//             { key: 'image_url', value: uploadedImageUrl },
//             { key: 'location', value: parsedBody.location || '' },
//             { key: 'date', value: parsedBody.date || '' },
//             { key: 'time', value: parsedBody.time || '' },
//             { key: 'color', value: parsedBody.color || '' },
//             { key: 'size', value: parsedBody.size || '' },
//             { key: 'frame', value: parsedBody.frame || '' },
//             { key: 'type', value: parsedBody.type || '' },
//             { key: 'registration', value: parsedBody.registration || '' },
//           ],
//         }
//       })

//       const draftOrderInput = {
//         input: {
//           lineItems,
//           email: parsedBody.customer_email || '',
//           shippingAddress: {
//             firstName: parsedBody.shipping_first_name || '',
//             lastName: parsedBody.shipping_last_name || '',
//             address1: parsedBody.shipping_address1 || '',
//             city: parsedBody.shipping_city || '',
//             province: parsedBody.shipping_province || '',
//             country: parsedBody.shipping_country || '',
//             zip: parsedBody.shipping_zip || '',
//           },
//           // Add note with image URL as backup
//           note: `Custom Image: ${uploadedImageUrl}`,
//           tags: ['custom-print-order'],
//         },
//       }

//       const draftOrderResponse = await axios.post(
//         `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/2024-07/graphql.json`,
//         {
//           query: draftOrderQuery,
//           variables: draftOrderInput,
//         },
//         {
//           headers: {
//             'Content-Type': 'application/json',
//             'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN!,
//           },
//         }
//       )

//       console.log('🧠 Draft Order Response:', JSON.stringify(draftOrderResponse.data, null, 2))

//       const draftOrderData = draftOrderResponse.data?.data?.draftOrderCreate
//       if (!draftOrderData || draftOrderData.userErrors?.length) {
//         console.error('❌ Draft order errors:', draftOrderData?.userErrors)
//         throw new Error('Draft order creation failed')
//       }

//       const checkoutUrl = draftOrderData.draftOrder?.invoiceUrl
//       if (!checkoutUrl) {
//         throw new Error('No invoice URL returned from draft order')
//       }

//       console.log('✅ Draft Order created successfully')
//       console.log('🔗 Invoice URL:', checkoutUrl)

//       return response.created({
//         code: 201,
//         message: 'Draft order created successfully',
//         checkoutUrl,
//         uploadedImageUrl,
//         draftOrderId: draftOrderData.draftOrder?.id,
//       })
//     } catch (error) {
//       console.error('❌ Checkout error =>', error.message)
//       return response.internalServerError({ error: error.message })
//     }
//   }

//   async shopifyOrderPaid({ request, response }: HttpContext) {
//     let shopifyOrder: any

//     try {
//       shopifyOrder = request.body()
//       console.log('✅ Shopify order received:', shopifyOrder?.id)

//       // Validate webhook payload
//       if (!shopifyOrder || !shopifyOrder.id) {
//         console.error('❌ Invalid Shopify order payload')
//         return response.badRequest({ message: 'Invalid order payload' })
//       }

//       // Only process paid orders
//       if (shopifyOrder.financial_status !== 'paid') {
//         console.log(`⏭️ Order status: ${shopifyOrder.financial_status}, skipping processing`)
//         return response.ok({
//           message: `Order not paid (${shopifyOrder.financial_status})`,
//           orderId: shopifyOrder.id,
//         })
//       }

//       const GELATO_API_KEY = Env.get('GELATO_API_KEY')
//       if (!GELATO_API_KEY) {
//         console.error('❌ Missing Gelato API key')
//         return response.internalServerError({ message: 'Missing Gelato API key' })
//       }

//       console.log('🔑 Gelato API Key found')
//       const GELATO_ORDER_URL = 'https://order.gelatoapis.com/v4/orders'

//       // Fetch available Gelato products
//       console.log('🔍 Fetching available Gelato products...')
//       let availableProducts: any[] = []
//       let productMappings: Record<string, string> = {}

//       try {
//         const productsResponse = await axios.get('https://product.gelatoapis.com/v3/products', {
//           headers: {
//             'X-API-KEY': GELATO_API_KEY,
//             'Content-Type': 'application/json',
//           },
//           timeout: 10000,
//         })

//         availableProducts = productsResponse.data.products || []
//         console.log(`✅ Found ${availableProducts.length} available Gelato products`)

//         // FIX: Properly extract product names and UIDs
//         availableProducts.forEach((product: any) => {
//           // Debug the product structure to find the correct property name
//           if (!product.name && !product.productName) {
//           }

//           const productName = product.name || product.productName || 'Unnamed Product'
//           const productUid = product.productUid || product.uid

//           if (productName && productUid) {
//             productMappings[productName] = productUid
//           } else {
//           }
//         })
//       } catch (error: any) {
//         console.error('❌ Failed to fetch Gelato products:', error.message)
//         // Continue with empty mappings
//       }

//       console.log('📋 Available product mappings:', productMappings)

//       // Function to find the best matching product
//       const findGelatoProduct = (shopifyItem: any): string | null => {
//         const itemTitle = shopifyItem.title?.trim()

//         // Strategy 1: Exact match
//         if (productMappings[itemTitle]) {
//           return productMappings[itemTitle]
//         }

//         // Strategy 2: Use first available product as fallback
//         const firstProductUid = Object.values(productMappings)[0]
//         if (firstProductUid) {
//           console.log(
//             `⚠️ No exact match for "${itemTitle}", using first available product: ${firstProductUid}`
//           )
//           return firstProductUid
//         }

//         console.log(`❌ No Gelato mapping found for: "${itemTitle}"`)
//         return null
//       }

//       const findImageUrl = async (item: any): Promise<string | null> => {
//         console.log(`🖼️ Finding image for: "${item.title}"`)

//         // Check line item properties for custom image
//         if (item.properties && item.properties.length > 0) {
//           console.log('🔍 Checking line item properties...')
//           const imageProperty = item.properties.find((p: any) =>
//             ['image', 'file', 'file_url', 'image_url', 'uploaded_image'].includes(
//               p.name?.toLowerCase()
//             )
//           )
//           if (imageProperty?.value) {
//             console.log(`✅ Found image in properties: ${imageProperty.value}`)
//             return imageProperty.value
//           }
//         }

//         console.warn(`⚠️ No custom image found for "${item.title}". Using placeholder.`)
//         return `https://via.placeholder.com/800x600/4A90E2/FFFFFF?text=${encodeURIComponent(item.title)}`
//       }

//       // Prepare customer data
//       const customer = {
//         firstName: (
//           shopifyOrder.customer?.first_name ||
//           shopifyOrder.billing_address?.first_name ||
//           'Customer'
//         ).substring(0, 100),
//         lastName: (
//           shopifyOrder.customer?.last_name ||
//           shopifyOrder.billing_address?.last_name ||
//           'Unknown'
//         ).substring(0, 100),
//         email: (
//           shopifyOrder.customer?.email ||
//           shopifyOrder.billing_address?.email ||
//           shopifyOrder.email ||
//           'no-email@example.com'
//         ).substring(0, 254),
//         phone: (
//           shopifyOrder.customer?.phone ||
//           shopifyOrder.billing_address?.phone ||
//           ''
//         ).substring(0, 20),
//       }

//       console.log('👤 Customer:', customer.email)

//       // Use shipping address or fallback to billing address
//       const address = shopifyOrder.shipping_address || shopifyOrder.billing_address
//       if (!address) {
//         console.error('❌ No shipping or billing address found')
//         return response.badRequest({ message: 'No address found in order' })
//       }

//       const shippingAddress = {
//         companyName: (address?.company || '').substring(0, 100),
//         firstName: (address?.first_name || '').substring(0, 100),
//         lastName: (address?.last_name || '').substring(0, 100),
//         addressLine1: (address?.address1 || '').substring(0, 200),
//         addressLine2: (address?.address2 || '').substring(0, 200),
//         city: (address?.city || '').substring(0, 100),
//         postalCode: (address?.zip || address?.postal_code || '').substring(0, 20),
//         stateCode: (address?.province_code || address?.state_code || '').substring(0, 10),
//         countryCode: (address?.country_code || '').substring(0, 2).toUpperCase(),
//       }

//       console.log('🏠 Shipping to:', `${shippingAddress.city}, ${shippingAddress.countryCode}`)

//       // Validate required address fields
//       if (
//         !shippingAddress.addressLine1 ||
//         !shippingAddress.city ||
//         !shippingAddress.postalCode ||
//         !shippingAddress.countryCode
//       ) {
//         console.error('❌ Incomplete shipping address')
//         return response.badRequest({
//           message: 'Incomplete shipping address',
//           address: shippingAddress,
//         })
//       }

//       const items: any[] = []
//       let skippedItems: string[] = []

//       // Check if there are any line items
//       if (!shopifyOrder.line_items || shopifyOrder.line_items.length === 0) {
//         console.error('❌ No line items found in order')
//         return response.badRequest({ message: 'No line items in order' })
//       }

//       console.log(`📦 Processing ${shopifyOrder.line_items.length} line item(s)`)

//       // Process each line item
//       for (const [index, item] of shopifyOrder.line_items.entries()) {
//         console.log(`\n--- Processing: ${item.title} (${item.quantity}x) ---`)

//         const gelatoUid = findGelatoProduct(item)
//         if (!gelatoUid) {
//           const skipReason = `${item.title} (no Gelato mapping)`
//           console.warn(`⚠️ ${skipReason}`)
//           skippedItems.push(skipReason)
//           continue
//         }

//         const fileUrl = await findImageUrl(item)
//         if (!fileUrl) {
//           const skipReason = `${item.title} (no image found)`
//           console.warn(`⚠️ ${skipReason}`)
//           skippedItems.push(skipReason)
//           continue
//         }

//         // Prepare item options from properties
//         const options: any = {}
//         if (item.properties && item.properties.length > 0) {
//           item.properties.forEach((prop: any) => {
//             if (
//               !['image', 'file', 'file_url', 'image_url', 'uploaded_image'].includes(
//                 prop.name?.toLowerCase()
//               )
//             ) {
//               const cleanKey = prop.name
//                 .toLowerCase()
//                 .replace(/[^a-z0-9]/g, '_')
//                 .substring(0, 50)
//               const cleanValue = String(prop.value || '').substring(0, 100)
//               if (cleanKey && cleanValue) {
//                 options[cleanKey] = cleanValue
//               }
//             }
//           })
//         }

//         items.push({
//           itemReferenceId: `shopify_${shopifyOrder.id}_item_${index + 1}`.substring(0, 100),
//           productUid: gelatoUid,
//           quantity: Math.max(1, Math.min(item.quantity || 1, 100)),
//           files: [{ url: fileUrl }],
//           ...(Object.keys(options).length > 0 && { options }),
//         })

//         console.log(`✅ Added to Gelato: ${item.quantity}x ${item.title}`)
//         console.log(`   Product UID: ${gelatoUid}`)
//       }

//       if (items.length === 0) {
//         console.error('❌ No valid items found for Gelato')
//         return response.badRequest({
//           message: 'No items could be processed for Gelato',
//           skippedItems,
//           orderId: shopifyOrder.id,
//         })
//       }

//       console.log(`\n📊 Processing complete: ${items.length} items ready for Gelato`)

//       // Prepare Gelato payload
//       const gelatoPayload = {
//         orderType: 'order',
//         orderReferenceId: `shopify_${shopifyOrder.id}`.substring(0, 100),
//         currency: (shopifyOrder.currency || 'USD').substring(0, 3).toUpperCase(),
//         customer,
//         shippingAddress,
//         items,
//         metadata: {
//           shopify_order_id: String(shopifyOrder.id).substring(0, 50),
//           shopify_order_name: (shopifyOrder.name || '').substring(0, 50),
//           shopify_order_number: String(shopifyOrder.order_number || '').substring(0, 50),
//           shopify_customer_id: String(shopifyOrder.customer?.id || '').substring(0, 50),
//         },
//       }

//       console.log('🚀 Sending to Gelato...')

//       // Send real request to Gelato
//       try {
//         const gelatoResponse = await axios.post(GELATO_ORDER_URL, gelatoPayload, {
//           headers: {
//             'X-API-KEY': GELATO_API_KEY,
//             'Content-Type': 'application/json',
//           },
//           timeout: 15000,
//         })

//         console.log('✅ Gelato Order Created Successfully!', {
//           gelatoOrderId: gelatoResponse.data.order?.id,
//           status: gelatoResponse.data.order?.status,
//         })

//         return response.ok({
//           message: 'Order sent to Gelato successfully',
//           gelatoOrderId: gelatoResponse.data.order?.id,
//           shopifyOrderId: shopifyOrder.id,
//           processedItems: items.length,
//           skippedItems: skippedItems.length > 0 ? skippedItems : undefined,
//         })
//       } catch (gelatoError: any) {
//         console.error('❌ Gelato API call failed:')
//         console.error('Status:', gelatoError.response?.status)
//         console.error('Error:', gelatoError.response?.data?.message || gelatoError.message)

//         // SPECIFIC HANDLING FOR COMPANY INFORMATION ERROR
//         if (gelatoError.response?.data?.message?.includes('company information')) {
//           console.error(
//             '🚨 ACTION REQUIRED: Please complete your company information in the Gelato portal!'
//           )
//           console.error('   Go to: https://dashboard.gelato.com/ and complete your company setup.')

//           return response.internalServerError({
//             message: 'Gelato account setup required',
//             error: 'Please complete company information in Gelato portal',
//             instructions:
//               'Login to https://dashboard.gelato.com/ and complete your company information in account settings',
//             orderId: shopifyOrder.id,
//           })
//         }

//         return response.internalServerError({
//           message: 'Failed to send order to Gelato',
//           error: gelatoError.response?.data?.message || gelatoError.message,
//           details: gelatoError.response?.data?.details,
//           orderId: shopifyOrder.id,
//         })
//       }
//     } catch (error: any) {
//       console.error('❌ Gelato Order Error:', error.message)
//       console.error('Stack trace:', error.stack)
//       return response.internalServerError({
//         message: 'Failed to process order',
//         error: error.message,
//         orderId: shopifyOrder?.id,
//       })
//     }
//   }
// }
