import { HttpContext } from '@adonisjs/core/http'
import axios from 'axios'
import fs from 'node:fs'
import FormData from 'form-data'
import Env from '#start/env'
import PDFDocument from 'pdfkit'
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

      // Create draft order using GraphQL API with allowDiscountCodesInCheckout enabled
      // REST API does NOT support enabling discount code field - must use GraphQL
      console.log('🛒 Creating Draft Order with Discount Code Field ENABLED (GraphQL)...')

      const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
      const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

      if (!storeDomain || !accessToken) {
        throw new Error(
          'Missing Shopify configuration (SHOPIFY_STORE_DOMAIN or SHOPIFY_ACCESS_TOKEN)'
        )
      }

      // Extract discount code if provided
      const discountCode = parsedBody.discount_code || parsedBody.discountCode

      // GraphQL mutation to create draft order with discount codes enabled
      const draftOrderQuery = `
        mutation draftOrderCreate($input: DraftOrderInput!) {
          draftOrderCreate(input: $input) {
            draftOrder {
              id
              invoiceUrl
              allowDiscountCodesInCheckout
              acceptAutomaticDiscounts
            }
            userErrors {
              field
              message
            }
          }
        }
      `

      // Prepare line items for GraphQL
      const lineItems = parsedBody.line_items.map((item: any) => {
        const customAttributes: Array<{ key: string; value: string }> = []

        // Add custom attributes
        if (parsedBody.location)
          customAttributes.push({ key: 'location', value: parsedBody.location || '' })
        if (parsedBody.date) customAttributes.push({ key: 'date', value: parsedBody.date || '' })
        if (parsedBody.time) customAttributes.push({ key: 'time', value: parsedBody.time || '' })
        if (parsedBody.color) customAttributes.push({ key: 'color', value: parsedBody.color || '' })
        if (parsedBody.size) customAttributes.push({ key: 'size', value: parsedBody.size || '' })
        if (parsedBody.frame) customAttributes.push({ key: 'frame', value: parsedBody.frame || '' })
        if (parsedBody.type) customAttributes.push({ key: 'type', value: parsedBody.type || '' })
        if (parsedBody.registration)
          customAttributes.push({ key: 'registration', value: parsedBody.registration || '' })

        return {
          variantId: `gid://shopify/ProductVariant/${item.variant_id}`,
          quantity: item.quantity || 1,
          ...(customAttributes.length > 0 && { customAttributes }),
        }
      })

      // Prepare draft order input with discount codes ENABLED
      const draftOrderInput: any = {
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
          note: discountCode
            ? `Discount Code: ${discountCode}\nEnter this code at checkout to apply discount.`
            : '',
          tags: ['custom-print-order'],
          // CRITICAL: This enables the discount code field on checkout page
          allowDiscountCodesInCheckout: true,
          // Optional: Set to false if you only want manual discount codes, not automatic discounts
          acceptAutomaticDiscounts: false,
        },
      }

      // Create draft order using GraphQL API
      const draftOrderResponse = await axios.post(
        `https://${storeDomain}/admin/api/2024-07/graphql.json`,
        {
          query: draftOrderQuery,
          variables: draftOrderInput,
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )

      console.log('🛒 Draft Order Response:', JSON.stringify(draftOrderResponse.data, null, 2))

      const draftOrderData = draftOrderResponse.data?.data?.draftOrderCreate
      if (!draftOrderData || draftOrderData.userErrors?.length) {
        console.error('❌ Draft order errors:', draftOrderData?.userErrors)
        throw new Error(
          draftOrderData?.userErrors?.map((e: any) => e.message).join(', ') ||
            'Draft order creation failed'
        )
      }

      const draftOrder = draftOrderData.draftOrder
      if (!draftOrder || !draftOrder.invoiceUrl) {
        throw new Error('No invoice URL returned from draft order')
      }

      let checkoutUrl = draftOrder.invoiceUrl

      // Verify discount codes are enabled
      if (!draftOrder.allowDiscountCodesInCheckout) {
        console.warn(
          '⚠️ WARNING: allowDiscountCodesInCheckout is false - discount field may not show!'
        )
      } else {
        console.log('✅ Discount codes enabled on checkout page')
      }

      // Add discount code to invoice URL as query parameter to pre-fill it (optional)
      if (discountCode) {
        checkoutUrl = `${checkoutUrl}?discount=${encodeURIComponent(discountCode)}`
        console.log('🎟️ Discount code added to checkout URL:', discountCode)
      }

      const draftOrderId = draftOrder.id

      console.log('✅ Draft Order created successfully')
      console.log('🔗 Invoice URL:', checkoutUrl)
      console.log(
        '🎟️ Discount code field is ENABLED on checkout page (allowDiscountCodesInCheckout: true)'
      )

      return response.created({
        code: 201,
        message: 'Draft order created successfully with discount code field enabled',
        checkoutUrl,
        draftOrderId,
        discountCodeFieldVisible: true,
        allowDiscountCodesInCheckout: draftOrder.allowDiscountCodesInCheckout,
        discountCode: discountCode || null,
        note: discountCode
          ? `Discount code field is ENABLED on checkout page. Code: ${discountCode} (pre-filled in URL)`
          : 'Discount code field is ENABLED on checkout page - customers can enter discount codes',
      })
    } catch (error) {
      console.error('❌ Checkout error =>', error.message)
      return response.internalServerError({ error: error.message })
    }
  }

  /**
   * Handle order update webhook - fires when order is created/updated
   * This is called earlier than order-paid, so we can copy note immediately
   */
  async shopifyOrderUpdate({ request, response }: HttpContext) {
    let shopifyOrder: any

    try {
      shopifyOrder = request.body()
      console.log('📦 Shopify order update received:', shopifyOrder?.id)

      // Validate webhook payload
      if (!shopifyOrder || !shopifyOrder.id) {
        console.error('❌ Invalid Shopify order payload')
        return response.badRequest({ message: 'Invalid order payload' })
      }

      // Copy note from draft order to order (runs when order is created)
      console.log('📝 Order update: Checking and copying draft order note...')
      try {
        const draftOrderNote = await this.getDraftOrderNoteFromOrder(shopifyOrder.id)
        if (draftOrderNote && draftOrderNote.trim() !== '') {
          const currentNote = shopifyOrder.note || ''
          if (currentNote.trim() !== draftOrderNote.trim()) {
            console.log('📝 Copying draft order note to order (from order update webhook)...')
            await this.updateOrderNote(shopifyOrder.id, draftOrderNote)
            console.log('✅ Note copied successfully from order update webhook')
          } else {
            console.log('✅ Order note already matches draft order note')
          }
        } else {
          console.log('⚠️ No draft order note found in order update webhook')
        }
      } catch (error: any) {
        console.warn(`⚠️ Failed to copy note in order update webhook: ${error.message}`)
        // Don't fail the webhook - order-paid will try again
      }

      return response.ok({ message: 'Order update processed', orderId: shopifyOrder.id })
    } catch (error: any) {
      console.error('❌ Order update webhook error:', error.message)
      return response.internalServerError({ error: error.message })
    }
  }

  async shopifyOrderPaid({ request, response }: HttpContext) {
    let shopifyOrder: any

    try {
      shopifyOrder = request.body()
      console.log('✅ Shopify order received:', shopifyOrder?.id)
      console.log('📋 Order details:', {
        id: shopifyOrder?.id,
        name: shopifyOrder?.name,
        email: shopifyOrder?.email,
        financial_status: shopifyOrder?.financial_status,
        line_items_count: shopifyOrder?.line_items?.length,
      })

      // Validate webhook payload
      if (!shopifyOrder || !shopifyOrder.id) {
        console.error('❌ Invalid Shopify order payload')
        return response.badRequest({ message: 'Invalid order payload' })
      }

      // ALWAYS try to copy note from draft order (even if order has a note, draft order might have updated note)
      console.log('📝 Checking and copying draft order note to final order...')
      try {
        const draftOrderNote = await this.getDraftOrderNoteFromOrder(shopifyOrder.id)
        if (draftOrderNote && draftOrderNote.trim() !== '') {
          console.log('✅ Found draft order note')
          console.log('📋 Note content:', draftOrderNote)

          // Check if order note is different or missing
          const currentNote = shopifyOrder.note || ''
          if (currentNote.trim() !== draftOrderNote.trim()) {
            console.log('📝 Order note differs from draft order note, updating...')

            // Try to update order note with retry logic
            let updateSuccess = false
            let retries = 5 // Increased retries

            while (retries > 0 && !updateSuccess) {
              try {
                await this.updateOrderNote(shopifyOrder.id, draftOrderNote)
                shopifyOrder.note = draftOrderNote
                updateSuccess = true
                console.log('✅ Draft order note copied to final order successfully')
              } catch (updateError: any) {
                retries--
                const waitTime = (6 - retries) * 1000 // Exponential backoff: 1s, 2s, 3s, 4s, 5s
                if (retries > 0) {
                  console.warn(
                    `⚠️ Failed to update order note, retrying in ${waitTime}ms... (${retries} attempts left)`
                  )
                  console.warn(`Error: ${updateError.message}`)
                  if (updateError.response) {
                    console.warn(`Response status: ${updateError.response.status}`)
                    console.warn(`Response data:`, JSON.stringify(updateError.response.data))
                  }
                  // Wait before retry with exponential backoff
                  await new Promise((resolve) => setTimeout(resolve, waitTime))
                } else {
                  console.error(
                    `❌ Failed to update order note after all retries: ${updateError.message}`
                  )
                  if (updateError.response) {
                    console.error(`Response status: ${updateError.response.status}`)
                    console.error(`Response data:`, JSON.stringify(updateError.response.data))
                  }
                  // Still set the note in memory so webhook can use it
                  shopifyOrder.note = draftOrderNote
                  console.log('⚠️ Note set in memory but may not be saved to order')
                }
              }
            }
          } else {
            console.log('✅ Order note already matches draft order note')
          }
        } else {
          if (shopifyOrder.note) {
            console.log(
              '📝 Order has note but no draft order note found:',
              shopifyOrder.note.substring(0, 100)
            )
          } else {
            console.warn('⚠️ No draft order note found and order has no note')
          }
        }
      } catch (error: any) {
        console.error(`❌ Failed to copy draft order note: ${error.message}`)
        console.error('Stack:', error.stack)
        // Continue processing - note might not be critical
      }

      // Log order note (transferred from draft order or copied)
      if (shopifyOrder.note) {
        console.log('📝 Order note (from draft order):', shopifyOrder.note.substring(0, 200))
        const imageUrlMatch = shopifyOrder.note.match(/CUSTOM_IMAGE_URL:(https?:\/\/[^\s]+)/)
        if (imageUrlMatch) {
          console.log('✅ Image URL found in order note:', imageUrlMatch[1])
        }
      } else {
        console.warn('⚠️ No note found in order - draft order note may not have been transferred')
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

        // Build product mappings: use name if available, otherwise use UID as key
        // IMPORTANT: For exact matching, Shopify product title/SKU must match Gelato product name/UID
        availableProducts.forEach((product: any) => {
          const productName = product.name || product.productName
          const productUid = product.productUid || product.uid

          if (productUid) {
            // If product has a name, map it (exact match required)
            if (productName && productName !== 'Unnamed Product' && productName.trim() !== '') {
              productMappings[productName.trim()] = productUid
            }
            // Also map by UID itself (for direct matching via SKU)
            productMappings[productUid] = productUid
            // Map lowercase versions for case-insensitive matching
            if (productName && productName !== 'Unnamed Product' && productName.trim() !== '') {
              productMappings[productName.trim().toLowerCase()] = productUid
              productMappings[productName.trim().toUpperCase()] = productUid
            }
          }
        })
      } catch (error: any) {
        console.error('❌ Failed to fetch Gelato products:', error.message)
        // Continue with empty mappings
      }

      console.log('📋 Available product mappings:', productMappings)
      console.log(`📊 Total products available: ${availableProducts.length}`)

      // EXACT VARIANT MAPPING for Gelato Products
      // Based on Shopify variant SKU to Gelato product mapping from your product management interface
      // This maps Shopify SKUs to exact Gelato product UIDs
      const gelatoVariantMapping: Record<string, string> = {
        // ===== CANVA PRODUCT VARIANTS =====
        // 12X16 variants (30x40 cm / 12x16")
        '2b00532-f316-4ab6-bdfa-bbf86bcddf81':
          'canvas_300x400-mm-12x16-inch_canvas_wood-fsc-slim_4-0_ver', // 12X16 / no frame (Slim)
        '13b3f4fc-f8ab-4ecd-ad89-bf588a3730dc':
          'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 12X16 / black (Black frame)
        'b0ddbbe0-1893-468d-9291-561ed15400f1':
          'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 12X16 / wood (Wood frame) - will search for exact match

        // 18X24 variants (45x60 cm / 18x24")
        '6e133e55-f565-485d-95ba-618f29ecbfc4':
          'canvas_400x500-mm-16x20-inch_canvas_wood-fsc-thick_4-0_ver', // 18X24 / no frame (Slim) - will search for exact match

        // 24X32 variants (60x80 cm / 24x32")
        'bd90e6fb-abe7-4f80-80d4-5e121715b19c':
          'canvas_s_product_cf_500x500-mm_cm_canvas_cthck_wood-fsc-slim_cl_4-0_hor', // 24X32 / no frame (Slim) - will search for exact match
        'ee6762b0-530b-4f55-92c8-45cb2ec5a79d':
          'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 24X32 / black (Black frame) - will search for exact match
        '7c3f520e-01ae-4cd6-b236-3ebf972a238':
          'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 24X32 / wood (Wood frame) - will search for exact match

        // ===== POSTER PRODUCT VARIANTS =====
        // 12X18 variants (30x45 cm / 12x18") - Note: Add actual SKUs when available
        // 'POSTER-12X18-NO-FRAME-SKU': 'posters_pf_305x406-mm_pt_65-lb-cover-coated-silk_cl_4-0_ct_glossy-protection_prt_1-1_ver', // 12X18 / no frame
        // 'POSTER-12X18-BLACK-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 12X18 / black frame
        // 'POSTER-12X18-WHITE-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 12X18 / white frame
        // 'POSTER-12X18-WOOD-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 12X18 / wood frame

        // 18X24 variants (45x60 cm / 18x24")
        // 'POSTER-18X24-NO-FRAME-SKU': 'posters_pf_305x406-mm_pt_65-lb-cover-coated-silk_cl_4-0_ct_glossy-protection_prt_1-1_ver', // 18X24 / no frame
        // 'POSTER-18X24-BLACK-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 18X24 / black frame
        // 'POSTER-18X24-WHITE-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 18X24 / white frame
        // 'POSTER-18X24-WOOD-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 18X24 / wood frame

        // 24X32 variants (60x80 cm / 24x32")
        // 'POSTER-24X32-NO-FRAME-SKU': 'large-posters_pf_500x700-mm_pt_170-gsm-coated-silk_cl_4-0_ver', // 24X32 / no frame
        // 'POSTER-24X32-BLACK-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 24X32 / black frame
        // 'POSTER-24X32-WHITE-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 24X32 / white frame
        // 'POSTER-24X32-WOOD-SKU': 'framed_poster_300x400-mm-12x16-inch_black_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor', // 24X32 / wood frame
      }

      // Helper function to find Gelato product by size and frame type from available products
      const findGelatoProductBySizeAndFrame = (
        sizeCm: string,
        frameType: 'slim' | 'black' | 'wood' | 'white' | 'no frame',
        isFramed: boolean,
        productType: 'canvas' | 'poster' = 'canvas'
      ): string | null => {
        const sizePattern = sizeCm.replace('x', 'x').toLowerCase() // e.g., "30x40", "45x60", "60x80"
        const frameKeywords: Record<string, string[]> = {
          'slim': ['slim', 'wood-fsc-slim'],
          'no frame': ['slim', 'wood-fsc-slim', 'unframed'],
          'black': ['black', 'black_wood', 'black-wood'],
          'white': ['white', 'white_wood', 'white-wood'],
          'wood': ['wood', 'wood-fsc', 'wood-frame'],
        }

        const keywords = frameKeywords[frameType] || []
        const typeKeywords =
          productType === 'poster' ? ['poster', 'posters', 'large-posters'] : ['canvas']

        for (const product of availableProducts) {
          const productUid = (product.productUid || product.uid || '').toLowerCase()
          const productName = (product.name || '').toLowerCase()

          // Check if product type matches (poster vs canvas)
          const hasProductTypeKeyword = typeKeywords.some((keyword) =>
            productUid.includes(keyword.toLowerCase())
          )

          if (!hasProductTypeKeyword) {
            continue
          }

          // Check if size matches (convert cm to mm for matching)
          // e.g., "30x45" cm should match "300x450" mm or "305x406" mm
          const sizeParts = sizePattern.split('x')
          if (sizeParts.length === 2) {
            const widthCm = Number.parseFloat(sizeParts[0])
            const heightCm = Number.parseFloat(sizeParts[1])
            const widthMm = Math.round(widthCm * 10) // Convert to mm
            const heightMm = Math.round(heightCm * 10)

            // Check for size match in UID (e.g., "300x450", "305x406")
            const sizeMatchPattern = `${widthMm}x${heightMm}` // e.g., "300x450"
            const sizeMatchPatternAlt = `${Math.round(widthCm)}x${Math.round(heightCm)}` // e.g., "30x45"

            const hasSizeMatch =
              productUid.includes(sizeMatchPattern) ||
              productUid.includes(sizeMatchPatternAlt) ||
              productName.includes(sizePattern)

            if (hasSizeMatch) {
              // For unframed products, check if it's not framed
              if (!isFramed && frameType === 'no frame') {
                // Should not contain frame keywords
                const hasFrame = ['frame', 'framed'].some((kw) => productUid.includes(kw))
                if (!hasFrame) {
                  return product.productUid || product.uid
                }
              } else if (isFramed) {
                // For framed products, check frame type
                const hasFrameKeyword = keywords.some((keyword) => productUid.includes(keyword))
                const hasFrameType = ['frame', 'framed'].some((kw) => productUid.includes(kw))
                if (hasFrameKeyword && hasFrameType) {
                  return product.productUid || product.uid
                }
              }
            }
          }
        }

        return null
      }

      // Function to find the best matching product - SMART MATCHING with product type detection
      const findGelatoProduct = (shopifyItem: any): string | null => {
        const itemTitle = shopifyItem.title?.trim()
        const itemSku = shopifyItem.sku?.trim()
        const itemVariantId = shopifyItem.variant_id

        console.log(`   Searching for Gelato product match:`)
        console.log(`     Title: "${itemTitle}"`)
        console.log(`     SKU: "${itemSku}"`)
        console.log(`     Variant ID: ${itemVariantId}`)

        // Strategy 0: EXACT SKU to Gelato Variant Mapping (HIGHEST PRIORITY)
        if (itemSku && gelatoVariantMapping[itemSku]) {
          const mappedUid = gelatoVariantMapping[itemSku]

          // Verify the mapped UID exists in available products
          const productExists = availableProducts.some((p) => (p.productUid || p.uid) === mappedUid)

          if (productExists) {
            console.log(`   ✅ EXACT SKU variant mapping: "${itemSku}" -> ${mappedUid}`)
            return mappedUid
          } else {
            console.log(
              `   ⚠️ Mapped UID not found in available products, trying to find by size and frame...`
            )

            // Try to find by size and frame from item properties
            const frame = shopifyItem.properties?.find((p: any) => p.name === 'frame')?.value || ''
            const size = shopifyItem.properties?.find((p: any) => p.name === 'size')?.value || ''

            // Determine product type (canvas or poster) from title
            const isPoster = itemTitle?.toLowerCase().includes('poster')
            const productType: 'canvas' | 'poster' = isPoster ? 'poster' : 'canvas'

            // Extract size info from variant title or properties
            let sizeCm = ''
            let frameType: 'slim' | 'black' | 'wood' | 'white' | 'no frame' = 'no frame'
            let isFramed = false

            if (size) {
              // Convert size like "12X16" or "12X18" to cm
              const sizeMatch = size.match(/(\d+)X(\d+)/i)
              if (sizeMatch) {
                const w = Number.parseInt(sizeMatch[1])
                const h = Number.parseInt(sizeMatch[2])
                sizeCm = `${Math.round(w * 2.54)}x${Math.round(h * 2.54)}` // Convert inches to cm
              }
            } else if (itemTitle) {
              // Try to extract size from title like "12X18" or "12X16"
              const titleSizeMatch = itemTitle.match(/(\d+)X(\d+)/i)
              if (titleSizeMatch) {
                const w = Number.parseInt(titleSizeMatch[1])
                const h = Number.parseInt(titleSizeMatch[2])
                sizeCm = `${Math.round(w * 2.54)}x${Math.round(h * 2.54)}`
              }
            }

            if (frame) {
              const frameLower = frame.toLowerCase()
              frameType = frameLower.includes('black')
                ? 'black'
                : frameLower.includes('white')
                  ? 'white'
                  : frameLower.includes('wood')
                    ? 'wood'
                    : frameLower.includes('no frame') || frameLower === 'slim'
                      ? 'no frame'
                      : 'no frame'
              isFramed = !frameLower.includes('no frame') && frameLower !== 'slim'
            } else if (itemTitle) {
              // Extract frame type from title like "12X18 / black" or "12X18 / no frame"
              const titleFrameMatch = itemTitle.match(/\/(\s*)(black|white|wood|no frame|slim)/i)
              if (titleFrameMatch) {
                const frameFromTitle = titleFrameMatch[2].toLowerCase()
                frameType = frameFromTitle.includes('black')
                  ? 'black'
                  : frameFromTitle.includes('white')
                    ? 'white'
                    : frameFromTitle.includes('wood')
                      ? 'wood'
                      : 'no frame'
                isFramed = !frameFromTitle.includes('no frame') && frameFromTitle !== 'slim'
              }
            }

            if (sizeCm) {
              const found = findGelatoProductBySizeAndFrame(
                sizeCm,
                frameType,
                isFramed,
                productType
              )
              if (found) {
                console.log(
                  `   ✅ Found by size and frame: "${sizeCm}" ${frameType} ${isFramed ? 'framed' : 'unframed'} ${productType} -> ${found}`
                )
                return found
              }
            }
          }
        }

        // Strategy 1: Exact title match (case-insensitive)
        if (itemTitle) {
          const titleLower = itemTitle.toLowerCase()
          const titleUpper = itemTitle.toUpperCase()

          if (productMappings[itemTitle]) {
            const matched = productMappings[itemTitle]
            console.log(`   ✅ Exact title match: "${itemTitle}" -> ${matched}`)
            return matched
          }
          if (productMappings[titleLower]) {
            const matched = productMappings[titleLower]
            console.log(`   ✅ Exact title match (lowercase): "${itemTitle}" -> ${matched}`)
            return matched
          }
          if (productMappings[titleUpper]) {
            const matched = productMappings[titleUpper]
            console.log(`   ✅ Exact title match (uppercase): "${itemTitle}" -> ${matched}`)
            return matched
          }
        }

        // Strategy 2: SKU match (exact)
        if (itemSku && productMappings[itemSku]) {
          const matched = productMappings[itemSku]
          console.log(`   ✅ SKU match: "${itemSku}" -> ${matched}`)
          return matched
        }

        // Strategy 3: Product type-based matching (SMART MATCHING)
        // Map common Shopify product names to Gelato product type keywords
        const productTypeMap: Record<string, string[]> = {
          // Canvas variations
          'canva': ['canvas'],
          'canvas': ['canvas'],
          'canv': ['canvas'],

          // Poster variations
          'poster': ['poster', 'large-posters', 'posters_'],
          'posters': ['poster', 'large-posters', 'posters_'],

          // Card variations
          'card': ['cards', 'creased-cards', 'pack_of_cards'],
          'cards': ['cards', 'creased-cards', 'pack_of_cards'],

          // Frame variations
          'frame': ['frame', 'framed_poster'],
          'framed': ['frame', 'framed_poster'],

          // Apparel variations
          'hoodie': ['hoodie', 'apparel'],
          't-shirt': ['t-shirt', 'apparel'],
          'tshirt': ['t-shirt', 'apparel'],
          'sweatshirt': ['sweatshirt', 'apparel'],

          // Other products
          'phonecase': ['phonecase'],
          'flyer': ['flyers'],
          'wood': ['wood_print'],
          'foam': ['foam_print'],
        }

        if (itemTitle) {
          const titleLower = itemTitle.toLowerCase().trim()
          // Check if title matches any product type
          for (const [productType, keywords] of Object.entries(productTypeMap)) {
            if (titleLower === productType || titleLower.includes(productType)) {
              // Find matching Gelato product by keyword in UID
              for (const keyword of keywords) {
                for (const product of availableProducts) {
                  const productUid = (product.productUid || product.uid || '').toLowerCase()
                  if (productUid.includes(keyword.toLowerCase())) {
                    const matchedUid = product.productUid || product.uid
                    return matchedUid
                  }
                }
              }
            }
          }
        }

        // Strategy 4: SKU contains Gelato UID pattern
        if (itemSku) {
          for (const [mappedKey, mappedUid] of Object.entries(productMappings)) {
            if (itemSku === mappedUid || itemSku === mappedKey) {
              console.log(`   ✅ SKU to UID match: "${itemSku}" -> ${mappedUid}`)
              return mappedUid
            }
          }
        }

        // No match found
        console.log(`   ❌ No Gelato mapping found for: "${itemTitle}"`)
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

      // Format: firstName lastName, empty, addressLine1, empty, postCode city
      const fullName = `${address?.first_name || ''} ${address?.last_name || ''}`.trim()
      const postCode = (address?.zip || address?.postal_code || '').trim()
      const city = (address?.city || '').trim()

      // Extract country code - required by Gelato
      const countryCode = (address?.country_code || '').substring(0, 2).toUpperCase()
      if (!countryCode) {
        console.error('❌ Missing country code in address')
        return response.badRequest({
          message: 'Missing country code in shipping address',
          address: address,
        })
      }

      const shippingAddress = {
        firstName: fullName.substring(0, 100),
        lastName: '', // Empty as per requirement
        addressLine1: (address?.address1 || '').substring(0, 200),
        addressLine2: '', // Empty as per requirement
        city: city.substring(0, 100), // City only (e.g., "Segrate")
        postCode: postCode.substring(0, 20), // Post code separately (e.g., "20054")
        state: address?.province_code || address?.state_code || '', // State/province code
        country: countryCode, // Country code (required by Gelato)
        countryIsoCode: countryCode, // Country ISO code (required by Gelato - must not be blank)
        destination: countryCode, // Destination country code
      }

      console.log('🏠 Shipping to:', `${shippingAddress.city}, ${shippingAddress.country}`)

      // Validate required address fields
      if (
        !shippingAddress.firstName ||
        !shippingAddress.addressLine1 ||
        !shippingAddress.city ||
        !shippingAddress.postCode ||
        !shippingAddress.country ||
        !shippingAddress.countryIsoCode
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

      // IMPORTANT: Check if order contains special variant ID 46706798985382
      // If this variant is found, SKIP Gelato completely and process PDF email instead
      const PDF_EMAIL_VARIANT_ID = '46706798985382'
      const hasPdfEmailVariant = shopifyOrder.line_items?.some(
        (item: any) => String(item.variant_id) === PDF_EMAIL_VARIANT_ID
      )

      if (hasPdfEmailVariant) {
        console.log(
          `📧 Special variant ${PDF_EMAIL_VARIANT_ID} detected - SKIPPING Gelato, Processing PDF email instead`
        )
        console.log(`⚠️ Order will NOT be sent to Gelato due to variant ${PDF_EMAIL_VARIANT_ID}`)
        console.log(`📦 Order line items:`, JSON.stringify(shopifyOrder.line_items, null, 2))
        console.log(`📝 Current order note: ${(shopifyOrder.note || '').substring(0, 200)}`)
        return await this.processPdfEmailOrder(shopifyOrder, response)
      }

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
      console.log('📦 Gelato Payload:', JSON.stringify(gelatoPayload, null, 2))

      // Check if order already exists in Gelato (prevent duplicates)
      const orderReferenceId = `shopify_${shopifyOrder.id}`
      try {
        const checkOrderResponse = await axios.get(
          `${GELATO_ORDER_URL}?orderReferenceId=${orderReferenceId}`,
          {
            headers: {
              'X-API-KEY': GELATO_API_KEY,
              'Content-Type': 'application/json',
            },
            timeout: 5000,
          }
        )

        if (checkOrderResponse.data && checkOrderResponse.data.length > 0) {
          console.log(`⏭️ Order ${shopifyOrder.id} already exists in Gelato, skipping duplicate`)
          return response.ok({
            message: 'Order already exists in Gelato',
            orderId: shopifyOrder.id,
            orderReferenceId: orderReferenceId,
            existingOrder: checkOrderResponse.data[0],
          })
        }
      } catch (checkError: any) {
        // If order doesn't exist, API might return 404 - that's fine, continue
        if (checkError.response?.status !== 404) {
          console.warn(`⚠️ Could not check for existing order: ${checkError.message}`)
          // Continue anyway - might be a network issue
        }
      }

      // Send real request to Gelato
      try {
        const gelatoResponse = await axios.post(GELATO_ORDER_URL, gelatoPayload, {
          headers: {
            'X-API-KEY': GELATO_API_KEY,
            'Content-Type': 'application/json',
          },
          timeout: 15000,
        })

        console.log(
          '📍 Shipping Address in Payload:',
          JSON.stringify(gelatoPayload.shippingAddress, null, 2)
        )
        console.log('📥 Full Gelato Response:', JSON.stringify(gelatoResponse.data, null, 2))
        console.log('✅ Gelato Order Created Successfully!', {
          gelatoOrderId: gelatoResponse.data.id || gelatoResponse.data.order?.id,
          orderReferenceId: gelatoResponse.data.orderReferenceId,
          fulfillmentStatus: gelatoResponse.data.fulfillmentStatus,
          financialStatus: gelatoResponse.data.financialStatus,
          currency: gelatoResponse.data.currency,
          totalInclVat: gelatoResponse.data.receipts?.[0]?.totalInclVat,
          shipmentMethod: gelatoResponse.data.shipment?.shipmentMethodName,
          minDeliveryDate: gelatoResponse.data.shipment?.minDeliveryDate,
          maxDeliveryDate: gelatoResponse.data.shipment?.maxDeliveryDate,
        })

        return response.ok({
          message: 'Order sent to Gelato successfully',
          gelatoOrderId: gelatoResponse.data.id || gelatoResponse.data.order?.id,
          orderReferenceId: gelatoResponse.data.orderReferenceId,
          fulfillmentStatus: gelatoResponse.data.fulfillmentStatus,
          financialStatus: gelatoResponse.data.financialStatus,
          shopifyOrderId: shopifyOrder.id,
          processedItems: items.length,
          skippedItems: skippedItems.length > 0 ? skippedItems : undefined,
        })
      } catch (gelatoError: any) {
        console.error('❌ Gelato API call failed:')
        console.error('Status:', gelatoError.response?.status)
        console.error('Error:', gelatoError.response?.data?.message || gelatoError.message)

        // Handle duplicate order error from Gelato
        if (
          gelatoError.response?.status === 409 ||
          gelatoError.response?.data?.message?.toLowerCase().includes('duplicate') ||
          gelatoError.response?.data?.message?.toLowerCase().includes('already exists')
        ) {
          console.log(`⏭️ Order ${shopifyOrder.id} already exists in Gelato (duplicate detected)`)
          return response.ok({
            message: 'Order already exists in Gelato',
            orderId: shopifyOrder.id,
            orderReferenceId: gelatoPayload.orderReferenceId,
          })
        }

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

  /**
   * Attach image to an existing checkout URL (draft order)
   * Use this after custom image generation is complete
   * Can be called asynchronously - doesn't block checkout page
   */
  async attachCheckoutImage({ request, response }: HttpContext) {
    try {
      console.log('🖼️ Received request to attach checkout image')

      const checkoutUrl = request.input('checkout_url') || request.input('checkoutUrl')
      const draftOrderId = request.input('draft_order_id') || request.input('draftOrderId')

      if (!checkoutUrl && !draftOrderId) {
        return response.badRequest({
          message: 'Either checkout_url or draft_order_id is required',
        })
      }

      const imageFile = request.file('image')
      if (!imageFile) {
        return response.badRequest({ message: 'Image file is required' })
      }

      console.log('📤 Uploading image to Shopify...')
      const uploadedImageUrl = await this.uploadImageToShopify(imageFile)
      console.log('✅ Uploaded Image URL:', uploadedImageUrl)

      // Find draft order by ID or invoice URL
      let finalDraftOrderId: string
      if (draftOrderId) {
        // Use draftOrderId directly (more reliable)
        finalDraftOrderId = draftOrderId.startsWith('gid://')
          ? draftOrderId
          : `gid://shopify/DraftOrder/${draftOrderId}`
        console.log('🔍 Using provided draftOrderId:', finalDraftOrderId)
      } else {
        // Search by invoice URL
        console.log('🔍 Searching for draft order by invoice URL...')
        console.log('📍 Invoice URL:', checkoutUrl)
        console.log(
          '💡 Tip: Using draft_order_id is more reliable. Pass it from the checkout creation response.'
        )

        // Add small delay to ensure draft order is available in API
        console.log('⏳ Waiting 1 second for draft order to be available in API...')
        await new Promise((resolve) => setTimeout(resolve, 1000))

        // Try GraphQL search first (faster and more reliable)
        let draftOrderMeta = await this.findDraftOrderByInvoiceUrlGraphQL(checkoutUrl!)

        // If GraphQL fails, try REST API
        if (!draftOrderMeta) {
          console.log('🔄 GraphQL search failed, trying REST API...')
          draftOrderMeta = await this.findDraftOrderByInvoiceUrlREST(checkoutUrl!)
        }

        if (!draftOrderMeta) {
          console.error('❌ Draft order not found for invoice URL:', checkoutUrl)
          return response.notFound({
            message: 'Draft order not found for provided checkout URL',
            checkoutUrl: checkoutUrl,
            suggestion:
              'Try using draft_order_id instead (returned from /checkout endpoint). The draft order may have been converted to a paid order or deleted.',
          })
        }
        finalDraftOrderId = draftOrderMeta.id
        console.log('✅ Found draft order:', finalDraftOrderId)
      }

      // Fetch current draft order details
      console.log('📥 Fetching draft order details...')
      let draftOrderDetails
      try {
        draftOrderDetails = await this.fetchDraftOrderDetails(finalDraftOrderId)
      } catch (error: any) {
        console.error('❌ GraphQL fetch failed, trying REST API fallback...')
        console.error('Error:', error.message)
        // Try REST API as fallback
        draftOrderDetails = await this.fetchDraftOrderDetailsREST(finalDraftOrderId)
      }

      // Update note with image URL (hidden from customer, used by webhook)
      const updatedNote = this.mergeImageIntoNote(draftOrderDetails.note, uploadedImageUrl)

      // Don't add image_url to line item properties (to keep it hidden on checkout page)
      // The image URL is stored in the note and will be read by the webhook when order is paid
      console.log('💾 Updating draft order note with image URL (hidden from checkout)...')

      // Update draft order - only update note, not line items
      await this.updateDraftOrderContent(finalDraftOrderId, {
        note: updatedNote,
        // Don't update lineItems - keep image URL hidden from checkout page
      })

      console.log('✅ Checkout image attached successfully')

      return response.ok({
        message: 'Checkout image attached successfully',
        checkoutUrl: checkoutUrl || 'N/A',
        draftOrderId: finalDraftOrderId,
        imageUrl: uploadedImageUrl,
      })
    } catch (error: any) {
      console.error('❌ attachCheckoutImage error =>', error.message)
      return response.internalServerError({ error: error.message })
    }
  }

  private async uploadImageToShopify(imageFile: any): Promise<string> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    const filePath = imageFile.tmpPath!
    const mimeType = imageFile.type === 'image' ? `image/${imageFile.subtype}` : imageFile.type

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
      `https://${storeDomain}/admin/api/2024-07/graphql.json`,
      { query: stagedUploadMutation, variables: { input: stagedInput } },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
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
    uploadForm.append('file', fs.createReadStream(filePath))

    await axios.post(stagedTarget.url, uploadForm, {
      headers: { ...uploadForm.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    })

    return stagedTarget.resourceUrl
  }

  private async findDraftOrderByInvoiceUrlGraphQL(
    invoiceUrl: string
  ): Promise<{ id: string; note: string } | null> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      return null
    }

    // Extract invoice token
    const extractInvoiceToken = (url: string): string | null => {
      if (!url) return null
      const match = url.match(/\/invoices\/([a-f0-9]+)/i)
      return match ? match[1] : null
    }

    const invoiceToken = extractInvoiceToken(invoiceUrl)
    const normalizeUrl = (url: string) => {
      if (!url) return ''
      return url.trim().replace(/\/+$/, '').split('?')[0].toLowerCase()
    }

    const normalizedInvoiceUrl = normalizeUrl(invoiceUrl)

    // Query draft orders using GraphQL
    const query = `
      query draftOrders($first: Int!, $after: String) {
        draftOrders(first: $first, after: $after) {
          edges {
            node {
              id
              invoiceUrl
              note
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `

    let hasNextPage = true
    let cursor: string | null = null
    let totalChecked = 0

    while (hasNextPage) {
      try {
        const graphqlResponse: any = await axios.post(
          `https://${storeDomain}/admin/api/2024-07/graphql.json`,
          {
            query,
            variables: { first: 50, after: cursor },
          },
          {
            headers: {
              'Content-Type': 'application/json',
              'X-Shopify-Access-Token': accessToken,
            },
          }
        )

        const draftOrders = graphqlResponse.data?.data?.draftOrders?.edges || []
        totalChecked += draftOrders.length
        console.log(
          `📋 GraphQL: Checking ${draftOrders.length} draft orders (total: ${totalChecked})...`
        )

        for (const edge of draftOrders) {
          const order = edge.node
          if (!order.invoiceUrl) continue

          const normalizedOrderUrl = normalizeUrl(order.invoiceUrl)

          // Try multiple matching strategies
          if (
            normalizedOrderUrl === normalizedInvoiceUrl ||
            order.invoiceUrl === invoiceUrl ||
            (invoiceToken && order.invoiceUrl.includes(invoiceToken))
          ) {
            console.log(`✅ Found draft order via GraphQL: ${order.id}`)
            return {
              id: order.id,
              note: order.note || '',
            }
          }
        }

        hasNextPage = graphqlResponse.data?.data?.draftOrders?.pageInfo?.hasNextPage || false
        cursor = graphqlResponse.data?.data?.draftOrders?.pageInfo?.endCursor || null
      } catch (error: any) {
        console.error(`❌ GraphQL query error: ${error.message}`)
        return null
      }
    }

    console.log(`❌ GraphQL: Searched ${totalChecked} draft orders, no match found`)
    return null
  }

  private async findDraftOrderByInvoiceUrlREST(
    invoiceUrl: string
  ): Promise<{ id: string; note: string } | null> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    // Extract invoice token from URL
    const extractInvoiceToken = (url: string): string | null => {
      if (!url) return null
      const match = url.match(/\/invoices\/([a-f0-9]+)/i)
      return match ? match[1] : null
    }

    const invoiceToken = extractInvoiceToken(invoiceUrl)
    console.log(`🔎 REST API: Searching for invoice URL: ${invoiceUrl}`)
    if (invoiceToken) {
      console.log(`🔑 Extracted invoice token: ${invoiceToken}`)
    }

    // Normalize URLs for comparison
    const normalizeUrl = (url: string) => {
      if (!url) return ''
      return url.trim().replace(/\/+$/, '').split('?')[0].toLowerCase()
    }

    const normalizedInvoiceUrl = normalizeUrl(invoiceUrl)

    // Try without status filter (status=any might filter out recent orders)
    let nextUrl: string | null =
      `https://${storeDomain}/admin/api/2024-07/draft_orders.json?limit=250&fields=id,invoice_url,note&status=open`
    const visited = new Set<string>()
    let totalChecked = 0
    let pageCount = 0

    while (nextUrl) {
      pageCount++
      visited.add(nextUrl)

      try {
        const draftOrderResponse = await axios.get(nextUrl, {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        })

        const draftOrders = draftOrderResponse.data?.draft_orders || []
        totalChecked += draftOrders.length
        console.log(
          `📋 REST Page ${pageCount}: Checking ${draftOrders.length} draft orders (total: ${totalChecked})...`
        )

        // Try multiple matching strategies
        const match = draftOrders.find((order: any) => {
          if (!order.invoice_url) return false

          const normalizedOrderUrl = normalizeUrl(order.invoice_url)

          // Strategy 1: Exact normalized match
          if (normalizedOrderUrl === normalizedInvoiceUrl) {
            console.log(`✅ Match found (exact): Order ID ${order.id}`)
            return true
          }

          // Strategy 2: Exact match (case-sensitive)
          if (order.invoice_url === invoiceUrl) {
            console.log(`✅ Match found (exact case-sensitive): Order ID ${order.id}`)
            return true
          }

          // Strategy 3: Match by invoice token if we extracted one
          if (invoiceToken) {
            const orderToken = extractInvoiceToken(order.invoice_url)
            if (orderToken && orderToken.toLowerCase() === invoiceToken.toLowerCase()) {
              console.log(`✅ Match found (token): Order ID ${order.id}`)
              return true
            }
          }

          // Strategy 4: Check if invoice URL contains the token
          if (invoiceToken && order.invoice_url.includes(invoiceToken)) {
            console.log(`✅ Match found (contains token): Order ID ${order.id}`)
            return true
          }

          return false
        })

        if (match) {
          console.log(
            `✅ Found draft order match: ID ${match.id}, Invoice URL: ${match.invoice_url}`
          )
          return {
            id: `gid://shopify/DraftOrder/${match.id}`,
            note: match.note || '',
          }
        }

        // Check for pagination
        const linkHeader = draftOrderResponse.headers?.link || draftOrderResponse.headers?.Link
        const possibleNext = this.extractNextLink(linkHeader)

        if (possibleNext && !visited.has(possibleNext)) {
          nextUrl = possibleNext
        } else {
          nextUrl = null
        }
      } catch (error: any) {
        console.error(`❌ Error fetching draft orders page: ${error.message}`)
        if (error.response?.status === 429) {
          console.log('⏳ Rate limited, waiting 2 seconds...')
          await new Promise((resolve) => setTimeout(resolve, 2000))
          continue
        }
        throw error
      }
    }

    console.log(
      `❌ REST API: Searched ${totalChecked} draft orders across ${pageCount} pages but no match found`
    )
    console.log(`   Looking for: ${invoiceUrl}`)
    if (invoiceToken) {
      console.log(`   Invoice token: ${invoiceToken}`)
    }
    console.log(`💡 Tip: Make sure the draft order hasn't been converted to a paid order`)
    return null
  }

  private async getDraftOrderNoteFromOrder(orderId: number): Promise<string | null> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    try {
      // Get order details to find draft order
      const orderResponse = await axios.get(
        `https://${storeDomain}/admin/api/2024-07/orders/${orderId}.json?fields=id,name,note,email,customer`,
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )

      const order = orderResponse.data?.order
      if (!order) {
        return null
      }

      console.log(`🔍 Searching for draft order for order ${orderId} (${order.name})...`)

      // Strategy 1: Search by order_id (most reliable if set)
      let draftOrderNote = await this.findDraftOrderByOrderId(orderId, storeDomain, accessToken)
      if (draftOrderNote) {
        return draftOrderNote
      }

      // Strategy 2: Search by order name (draft orders often have similar names)
      if (order.name) {
        console.log(`🔍 Strategy 2: Searching by order name: ${order.name}`)
        draftOrderNote = await this.findDraftOrderByName(order.name, storeDomain, accessToken)
        if (draftOrderNote) {
          return draftOrderNote
        }
      }

      // Strategy 3: Search by customer email (if available)
      const customerEmail = order.email || order.customer?.email
      if (customerEmail) {
        console.log(`🔍 Strategy 3: Searching by customer email: ${customerEmail}`)
        draftOrderNote = await this.findDraftOrderByEmail(customerEmail, storeDomain, accessToken)
        if (draftOrderNote) {
          return draftOrderNote
        }
      }

      // Strategy 4: Search recently completed draft orders (within last hour)
      console.log(`🔍 Strategy 4: Searching recently completed draft orders...`)
      draftOrderNote = await this.findRecentCompletedDraftOrder(storeDomain, accessToken)
      if (draftOrderNote) {
        return draftOrderNote
      }

      console.warn(`⚠️ No draft order found for order ${orderId} using any strategy`)
      return null
    } catch (error: any) {
      console.error(`❌ Error fetching draft order note: ${error.message}`)
      return null
    }
  }

  private async findDraftOrderByOrderId(
    orderId: number,
    storeDomain: string,
    accessToken: string
  ): Promise<string | null> {
    let nextUrl: string | null =
      `https://${storeDomain}/admin/api/2024-07/draft_orders.json?limit=250&fields=id,name,note,order_id`
    const visited = new Set<string>()

    while (nextUrl) {
      visited.add(nextUrl)
      const draftOrderResponse = await axios.get(nextUrl, {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      })

      const draftOrders = draftOrderResponse.data?.draft_orders || []
      const matchingDraftOrder = draftOrders.find((draft: any) => draft.order_id === orderId)

      if (matchingDraftOrder && matchingDraftOrder.note) {
        console.log(`✅ Found draft order by order_id (ID: ${matchingDraftOrder.id})`)
        return matchingDraftOrder.note
      }

      const linkHeader = draftOrderResponse.headers?.link || draftOrderResponse.headers?.Link
      const possibleNext = this.extractNextLink(linkHeader)

      if (possibleNext && !visited.has(possibleNext)) {
        nextUrl = possibleNext
      } else {
        nextUrl = null
      }
    }

    return null
  }

  private async findDraftOrderByName(
    orderName: string,
    storeDomain: string,
    accessToken: string
  ): Promise<string | null> {
    let nextUrl: string | null =
      `https://${storeDomain}/admin/api/2024-07/draft_orders.json?limit=250&fields=id,name,note,status`
    const visited = new Set<string>()

    while (nextUrl) {
      visited.add(nextUrl)
      const draftOrderResponse = await axios.get(nextUrl, {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      })

      const draftOrders = draftOrderResponse.data?.draft_orders || []
      // Look for draft orders with similar name or completed status
      const matchingDraftOrder = draftOrders.find(
        (draft: any) =>
          draft.name === orderName ||
          draft.name?.includes(orderName) ||
          (draft.status === 'completed' && draft.note)
      )

      if (matchingDraftOrder && matchingDraftOrder.note) {
        console.log(`✅ Found draft order by name (ID: ${matchingDraftOrder.id})`)
        return matchingDraftOrder.note
      }

      const linkHeader = draftOrderResponse.headers?.link || draftOrderResponse.headers?.Link
      const possibleNext = this.extractNextLink(linkHeader)

      if (possibleNext && !visited.has(possibleNext)) {
        nextUrl = possibleNext
      } else {
        nextUrl = null
      }
    }

    return null
  }

  private async findDraftOrderByEmail(
    email: string,
    storeDomain: string,
    accessToken: string
  ): Promise<string | null> {
    let nextUrl: string | null =
      `https://${storeDomain}/admin/api/2024-07/draft_orders.json?limit=250&fields=id,email,note,status`
    const visited = new Set<string>()

    while (nextUrl) {
      visited.add(nextUrl)
      const draftOrderResponse = await axios.get(nextUrl, {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      })

      const draftOrders = draftOrderResponse.data?.draft_orders || []
      const matchingDraftOrder = draftOrders.find(
        (draft: any) => draft.email === email && draft.note && draft.status === 'completed'
      )

      if (matchingDraftOrder && matchingDraftOrder.note) {
        console.log(`✅ Found draft order by email (ID: ${matchingDraftOrder.id})`)
        return matchingDraftOrder.note
      }

      const linkHeader = draftOrderResponse.headers?.link || draftOrderResponse.headers?.Link
      const possibleNext = this.extractNextLink(linkHeader)

      if (possibleNext && !visited.has(possibleNext)) {
        nextUrl = possibleNext
      } else {
        nextUrl = null
      }
    }

    return null
  }

  private async findRecentCompletedDraftOrder(
    storeDomain: string,
    accessToken: string
  ): Promise<string | null> {
    // Search for recently completed draft orders (within last hour)
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    let nextUrl: string | null =
      `https://${storeDomain}/admin/api/2024-07/draft_orders.json?limit=250&status=completed&fields=id,name,note,updated_at,order_id&updated_at_min=${oneHourAgo}`
    const visited = new Set<string>()

    while (nextUrl) {
      visited.add(nextUrl)
      const draftOrderResponse = await axios.get(nextUrl, {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      })

      const draftOrders = draftOrderResponse.data?.draft_orders || []
      // Look for completed draft orders with notes, sorted by most recent
      const matchingDraftOrder = draftOrders
        .filter((draft: any) => draft.note && draft.status === 'completed')
        .sort((a: any, b: any) => {
          const dateA = new Date(a.updated_at || 0).getTime()
          const dateB = new Date(b.updated_at || 0).getTime()
          return dateB - dateA
        })[0]

      if (matchingDraftOrder && matchingDraftOrder.note) {
        console.log(
          `✅ Found recent completed draft order (ID: ${matchingDraftOrder.id}, updated: ${matchingDraftOrder.updated_at})`
        )
        return matchingDraftOrder.note
      }

      const linkHeader = draftOrderResponse.headers?.link || draftOrderResponse.headers?.Link
      const possibleNext = this.extractNextLink(linkHeader)

      if (possibleNext && !visited.has(possibleNext)) {
        nextUrl = possibleNext
      } else {
        nextUrl = null
      }
    }

    return null
  }

  private async updateOrderNote(orderId: number, note: string): Promise<void> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    console.log(`📝 Updating order ${orderId} with note from draft order...`)
    console.log(`📋 Note length: ${note.length} characters`)

    // Try REST API first
    try {
      const response = await axios.put(
        `https://${storeDomain}/admin/api/2024-07/orders/${orderId}.json`,
        {
          order: {
            id: orderId,
            note: note,
          },
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )

      if (response.data?.order?.note) {
        console.log(`✅ Order note updated successfully via REST API`)
        console.log(`📋 Updated note: ${response.data.order.note.substring(0, 100)}...`)
        return
      } else {
        throw new Error('No note returned in response')
      }
    } catch (restError: any) {
      console.warn(`⚠️ REST API update failed: ${restError.message}`)
      console.log(`🔄 Trying GraphQL as fallback...`)

      // Try GraphQL as fallback
      try {
        const mutation = `
          mutation orderUpdate($input: OrderInput!) {
            orderUpdate(input: $input) {
              order { id note }
              userErrors { field message }
            }
          }
        `

        const response = await axios.post(
          `https://${storeDomain}/admin/api/2024-07/graphql.json`,
          {
            query: mutation,
            variables: {
              input: {
                id: `gid://shopify/Order/${orderId}`,
                note: note,
              },
            },
          },
          {
            headers: {
              'Content-Type': 'application/json',
              'X-Shopify-Access-Token': accessToken,
            },
          }
        )

        if (response.data?.errors) {
          throw new Error(`GraphQL errors: ${JSON.stringify(response.data.errors)}`)
        }

        const updateResult = response.data?.data?.orderUpdate
        if (updateResult?.userErrors && updateResult.userErrors.length > 0) {
          throw new Error(
            `GraphQL userErrors: ${updateResult.userErrors.map((e: any) => e.message).join(', ')}`
          )
        }

        if (updateResult?.order?.note) {
          console.log(`✅ Order note updated successfully via GraphQL`)
          console.log(`📋 Updated note: ${updateResult.order.note.substring(0, 100)}...`)
          return
        } else {
          throw new Error('No note returned in GraphQL response')
        }
      } catch (graphqlError: any) {
        console.error(`❌ GraphQL update also failed: ${graphqlError.message}`)
        throw new Error(
          `Both REST and GraphQL failed. REST: ${restError.message}, GraphQL: ${graphqlError.message}`
        )
      }
    }
  }

  private async fetchDraftOrderDetails(draftOrderId: string): Promise<{
    note: string
    lineItems: Array<{
      id: string
      quantity: number
      customAttributes: Array<{ key: string; value: string }>
    }>
  }> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    const query = `
      query draftOrder($id: ID!) {
        draftOrder(id: $id) {
          customAttributes { key value }
          lineItems(first: 50) {
            edges {
              node {
                id
                quantity
                customAttributes { key value }
              }
            }
          }
        }
      }
    `

    console.log(`🔍 Fetching draft order details for: ${draftOrderId}`)

    const response = await axios.post(
      `https://${storeDomain}/admin/api/2024-07/graphql.json`,
      { query, variables: { id: draftOrderId } },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      }
    )

    // Check for GraphQL errors
    if (response.data?.errors) {
      console.error('❌ GraphQL errors:', JSON.stringify(response.data.errors, null, 2))
      throw new Error(`GraphQL error: ${JSON.stringify(response.data.errors)}`)
    }

    const draftOrder = response.data?.data?.draftOrder
    if (!draftOrder) {
      console.error('❌ Draft order not found in response:', JSON.stringify(response.data, null, 2))
      throw new Error(
        `Unable to fetch draft order details. Response: ${JSON.stringify(response.data?.data || response.data)}`
      )
    }

    console.log(`✅ Draft order details fetched successfully`)

    const lineItems =
      draftOrder.lineItems?.edges?.map((edge: any) => ({
        id: edge.node.id,
        quantity: edge.node.quantity,
        customAttributes: edge.node.customAttributes || [],
      })) || []

    // Extract note from customAttributes if available, otherwise use empty string
    const noteAttribute = draftOrder.customAttributes?.find(
      (attr: any) => attr.key === 'note' || attr.key === 'CUSTOM_IMAGE_URL'
    )
    const note = noteAttribute?.value || ''

    return {
      note,
      lineItems,
    }
  }

  private async fetchDraftOrderDetailsREST(draftOrderId: string): Promise<{
    note: string
    lineItems: Array<{
      id: string
      quantity: number
      customAttributes: Array<{ key: string; value: string }>
    }>
  }> {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    // Extract numeric ID from GID format
    const numericId = draftOrderId.replace('gid://shopify/DraftOrder/', '')
    console.log(`🔍 Fetching draft order via REST API: ${numericId}`)

    const response = await axios.get(
      `https://${storeDomain}/admin/api/2024-07/draft_orders/${numericId}.json`,
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
      }
    )

    const draftOrder = response.data?.draft_order
    if (!draftOrder) {
      throw new Error('Unable to fetch draft order details via REST API')
    }

    console.log(`✅ Draft order details fetched via REST API`)

    // Convert REST API format to match GraphQL format
    const lineItems =
      draftOrder.line_items?.map((item: any, index: number) => ({
        id: item.id || `gid://shopify/DraftOrderLineItem/${item.id || index}`,
        quantity: item.quantity || 1,
        customAttributes:
          item.properties?.map((prop: any) => ({
            key: prop.name || '',
            value: prop.value || '',
          })) || [],
      })) || []

    return {
      note: draftOrder.note || '',
      lineItems,
    }
  }

  private extractNextLink(linkHeader?: string): string | null {
    if (!linkHeader) {
      return null
    }

    const nextPart = linkHeader
      .split(',')
      .map((part) => part.trim())
      .find((part) => part.includes('rel="next"'))

    if (!nextPart) {
      return null
    }

    const urlMatch = nextPart.match(/<([^>]+)>/)
    return urlMatch?.[1] || null
  }

  private mergeImageIntoNote(note: string, imageUrl: string): string {
    const sanitizedNote = (note || '').replace(/CUSTOM_IMAGE_URL:https?:\/\/\S+/g, '').trim()
    const imageMarker = `CUSTOM_IMAGE_URL:${imageUrl}`
    return sanitizedNote ? `${sanitizedNote}\n${imageMarker}` : imageMarker
  }

  private async updateDraftOrderContent(
    draftOrderId: string,
    payload: { note?: string; lineItems?: any[] }
  ) {
    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    if (!storeDomain || !accessToken) {
      throw new Error('Missing Shopify configuration')
    }

    console.log(`💾 Updating draft order: ${draftOrderId}`)
    console.log(`   Line items to update: ${payload.lineItems?.length || 0}`)

    const numericId = draftOrderId.replace('gid://shopify/DraftOrder/', '')

    // Update line items using REST API (GraphQL doesn't support updating by line item ID)
    if (payload.lineItems && payload.lineItems.length > 0) {
      console.log(`📤 Updating line items via REST API for draft order: ${numericId}`)

      // Fetch current draft order to get line items with variant IDs
      const currentDraftOrder = await axios.get(
        `https://${storeDomain}/admin/api/2024-07/draft_orders/${numericId}.json`,
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )

      const draftOrderData = currentDraftOrder.data?.draft_order
      if (!draftOrderData) {
        throw new Error('Unable to fetch draft order')
      }

      // Check draft order status - if checkout is open, updates won't propagate to final order
      const status = draftOrderData.status || 'open'
      const invoiceSent = draftOrderData.invoice_sent_at !== null
      console.log(`📊 Draft order status: ${status}, Invoice sent: ${invoiceSent}`)

      if (status === 'completed' || invoiceSent) {
        console.warn(
          `⚠️ Checkout is already open (status: ${status}, invoice_sent: ${invoiceSent})`
        )
        console.warn(`⚠️ Image will be added to draft order but may not appear in final order`)
        console.warn(`💡 Recommendation: Add image before customer opens checkout URL`)
      }

      const currentLineItems = draftOrderData.line_items || []

      // Map updated line items with their variant IDs
      const updatedLineItems = currentLineItems.map((currentItem: any) => {
        // Find matching updated item by extracting numeric ID from GraphQL ID
        const currentItemId = String(currentItem.id)
        const updatedItem = payload.lineItems?.find((item: any) => {
          const itemNumericId = item.id?.replace('gid://shopify/DraftOrderLineItem/', '')
          return itemNumericId === currentItemId
        })

        if (updatedItem) {
          // Convert customAttributes to properties format for REST API
          const properties = (updatedItem.customAttributes || []).map((attr: any) => ({
            name: attr.key,
            value: attr.value,
          }))

          return {
            id: currentItem.id,
            variant_id: currentItem.variant_id,
            quantity: updatedItem.quantity || currentItem.quantity,
            properties: properties,
          }
        }

        // Keep existing item if no update found
        return {
          id: currentItem.id,
          variant_id: currentItem.variant_id,
          quantity: currentItem.quantity,
          properties: currentItem.properties || [],
        }
      })

      // Update draft order with modified line items
      const updatePayload: any = {
        draft_order: {
          line_items: updatedLineItems,
        },
      }

      // Include note if provided
      if (payload.note !== undefined) {
        updatePayload.draft_order.note = payload.note
      }

      const response = await axios.put(
        `https://${storeDomain}/admin/api/2024-07/draft_orders/${numericId}.json`,
        updatePayload,
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )

      if (response.data?.draft_order) {
        console.log(`✅ Draft order line items updated successfully via REST API`)
      } else {
        throw new Error('Failed to update draft order via REST API')
      }
    } else if (payload.note !== undefined) {
      // Only update note if no line items to update
      console.log(`📝 Updating note via REST API for draft order: ${numericId}`)

      await axios.put(
        `https://${storeDomain}/admin/api/2024-07/draft_orders/${numericId}.json`,
        {
          draft_order: {
            note: payload.note,
          },
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': accessToken,
          },
        }
      )
      console.log(`✅ Draft order note updated successfully`)
    }
  }

  /**
   * Process order with PDF email instead of Gelato
   * For variant ID 46706798985382
   */
  private async processPdfEmailOrder(shopifyOrder: any, response: HttpContext['response']) {
    try {
      console.log('📧 Processing PDF email order...')
      console.log(`📦 Order ID: ${shopifyOrder.id}`)

      // CRITICAL: Verify this order contains the correct variant ID before processing
      const PDF_EMAIL_VARIANT_ID = '46706798985382'
      const hasPdfEmailVariant = shopifyOrder.line_items?.some(
        (item: any) => String(item.variant_id) === PDF_EMAIL_VARIANT_ID
      )

      if (!hasPdfEmailVariant) {
        console.error(
          `❌ SECURITY CHECK FAILED: Order ${shopifyOrder.id} does not contain variant ${PDF_EMAIL_VARIANT_ID}`
        )
        console.error(`   Order line items:`, JSON.stringify(shopifyOrder.line_items, null, 2))
        return response.badRequest({
          message: `Order does not contain required variant ${PDF_EMAIL_VARIANT_ID}`,
          orderId: shopifyOrder.id,
          reason: 'Variant validation failed',
        })
      }

      console.log(`✅ Variant ${PDF_EMAIL_VARIANT_ID} confirmed in order ${shopifyOrder.id}`)

      // DEDUPLICATION: Check if email has already been sent for this order
      const emailSentMarker = 'PDF_EMAIL_SENT'
      const orderNote = shopifyOrder.note || ''
      if (orderNote.includes(emailSentMarker)) {
        console.log(
          `⏭️ Email already sent for order ${shopifyOrder.id}, skipping duplicate processing`
        )
        return response.ok({
          message: 'Email already sent for this order',
          orderId: shopifyOrder.id,
          skipped: true,
        })
      }

      // Also check fresh order note from Shopify API (in case webhook note is stale)
      try {
        const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
        const accessToken = process.env.SHOPIFY_ACCESS_TOKEN
        if (storeDomain && accessToken) {
          const orderResponse = await axios.get(
            `https://${storeDomain}/admin/api/2024-07/orders/${shopifyOrder.id}.json?fields=id,note`,
            {
              headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': accessToken,
              },
              timeout: 5000,
            }
          )
          const freshOrderNote = orderResponse.data?.order?.note || ''
          if (freshOrderNote.includes(emailSentMarker)) {
            console.log(
              `⏭️ Email already sent for order ${shopifyOrder.id} (found in fresh order note), skipping duplicate processing`
            )
            return response.ok({
              message: 'Email already sent for this order',
              orderId: shopifyOrder.id,
              skipped: true,
            })
          }
        }
      } catch (checkError: any) {
        // If we can't check, continue processing (better to send duplicate than miss an email)
        console.warn(`⚠️ Could not check fresh order note for duplicates: ${checkError.message}`)
      }

      // IMPORTANT: Get the EXACT image URL from draft order note (not from order note which might be outdated)
      console.log('🔍 Step 1: Getting draft order note with image URL...')
      let imageUrl: string | null = null

      try {
        // Get draft order note directly (this has the latest image URL)
        const draftOrderNote = await this.getDraftOrderNoteFromOrder(shopifyOrder.id)
        console.log(
          `📋 Draft order note: ${draftOrderNote ? draftOrderNote.substring(0, 300) : 'NOT FOUND'}`
        )

        if (draftOrderNote) {
          // Pattern 1: CUSTOM_IMAGE_URL:https://...
          const imageUrlMatch1 = draftOrderNote.match(/CUSTOM_IMAGE_URL:(https?:\/\/[^\s\n]+)/)
          if (imageUrlMatch1 && imageUrlMatch1[1]) {
            imageUrl = imageUrlMatch1[1].trim()
            console.log(`✅ Found image URL from draft order note: ${imageUrl}`)
          }

          // Pattern 2: Direct shopify-staged-uploads URL
          if (!imageUrl) {
            const imageUrlMatch2 = draftOrderNote.match(
              /(https?:\/\/shopify-staged-uploads[^\s\n]+)/
            )
            if (imageUrlMatch2 && imageUrlMatch2[1]) {
              imageUrl = imageUrlMatch2[1].trim()
              console.log(`✅ Found image URL (direct pattern): ${imageUrl}`)
            }
          }
        }
      } catch (draftError: any) {
        console.warn(`⚠️ Could not get draft order note: ${draftError.message}`)
      }

      // Fallback: Try order note if draft order note didn't work
      if (!imageUrl) {
        const fallbackOrderNote = shopifyOrder.note || ''
        console.log(`📋 Fallback: Checking order note: ${fallbackOrderNote.substring(0, 300)}`)

        const imageUrlMatch1 = fallbackOrderNote.match(/CUSTOM_IMAGE_URL:(https?:\/\/[^\s\n]+)/)
        if (imageUrlMatch1 && imageUrlMatch1[1]) {
          imageUrl = imageUrlMatch1[1].trim()
          console.log(`✅ Found image URL from order note: ${imageUrl}`)
        }

        if (!imageUrl) {
          const imageUrlMatch2 = fallbackOrderNote.match(
            /(https?:\/\/shopify-staged-uploads[^\s\n]+)/
          )
          if (imageUrlMatch2 && imageUrlMatch2[1]) {
            imageUrl = imageUrlMatch2[1].trim()
            console.log(`✅ Found image URL (fallback pattern): ${imageUrl}`)
          }
        }
      }

      if (!imageUrl) {
        console.error('❌ No image URL found in draft order note or order note')
        console.error(`   Order ID: ${shopifyOrder.id}`)
        console.error(`   Order note: ${shopifyOrder.note || 'EMPTY'}`)
        return response.badRequest({
          message: 'No image URL found in draft order or order note',
          orderId: shopifyOrder.id,
        })
      }

      console.log(`📷 FINAL image URL to use: ${imageUrl}`)
      console.log(`   ⚠️ IMPORTANT: This should match the uploaded image URL`)
      console.log(`   Expected pattern: shopify-staged-uploads.../products/.../Screenshot_...`)
      console.log(`   Verifying this is the correct uploaded image...`)

      // CRITICAL: Verify the image URL matches the uploaded image pattern
      if (!imageUrl.includes('shopify-staged-uploads') || !imageUrl.includes('/products/')) {
        console.error(`❌ WARNING: Image URL doesn't match expected pattern!`)
        console.error(`   URL: ${imageUrl}`)
        console.error(`   This might be a wrong/certificate image!`)
      } else {
        console.log(`✅ Image URL pattern verified - looks correct`)
      }

      // Get customer email
      const customerEmail =
        shopifyOrder.customer?.email || shopifyOrder.billing_address?.email || shopifyOrder.email

      if (!customerEmail) {
        console.error('❌ No customer email found')
        return response.badRequest({
          message: 'No customer email found',
          orderId: shopifyOrder.id,
        })
      }

      console.log(`👤 Customer email: ${customerEmail}`)

      // Download the EXACT uploaded image - verify it's the correct one
      console.log('⬇️ Downloading EXACT uploaded image from:', imageUrl)
      console.log(`   Verifying this is the correct image...`)

      const imageResponse = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: {
          'Accept': 'image/*',
          'User-Agent': 'Mozilla/5.0',
        },
        validateStatus: (status) => status === 200,
      })

      const imageBuffer = Buffer.from(imageResponse.data)
      const contentType = imageResponse.headers['content-type'] || 'image/png'
      const contentLength = imageResponse.headers['content-length']

      console.log(`✅ Image downloaded successfully:`)
      console.log(`   - URL: ${imageUrl}`)
      console.log(
        `   - Size: ${imageBuffer.length} bytes${contentLength ? ` (expected: ${contentLength})` : ''}`
      )
      console.log(`   - Type: ${contentType}`)
      console.log(`   - Status: ${imageResponse.status}`)

      // Verify image is not empty
      if (imageBuffer.length === 0) {
        throw new Error('Downloaded image is empty')
      }

      // Log first few bytes to verify it's actually an image
      const imageSignature = imageBuffer.slice(0, 8).toString('hex')
      console.log(`   - Image signature: ${imageSignature}`)
      if (!imageSignature.startsWith('89504e47') && !imageSignature.startsWith('ffd8ff')) {
        console.warn(`   ⚠️ Warning: Image signature doesn't match PNG/JPEG format`)
      }

      // Validate it's actually an image
      if (!contentType.startsWith('image/')) {
        console.error(`❌ Invalid image type: ${contentType}`)
        return response.badRequest({
          message: 'Downloaded file is not an image',
          contentType,
          orderId: shopifyOrder.id,
        })
      }

      // Convert the EXACT uploaded image to PDF
      console.log(`📄 Converting uploaded image (${contentType}) to PDF...`)
      const pdfBuffer = await this.convertImageToPdf(imageBuffer)
      console.log(`✅ PDF created successfully (${pdfBuffer.length} bytes)`)

      // CRITICAL: Final deduplication check right before sending (prevent race condition)
      // Check one more time if email was sent while we were processing
      try {
        const finalCheckStoreDomain = process.env.SHOPIFY_STORE_DOMAIN
        const finalCheckAccessToken = process.env.SHOPIFY_ACCESS_TOKEN
        if (finalCheckStoreDomain && finalCheckAccessToken) {
          const finalCheckResponse = await axios.get(
            `https://${finalCheckStoreDomain}/admin/api/2024-07/orders/${shopifyOrder.id}.json?fields=id,note`,
            {
              headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': finalCheckAccessToken,
              },
              timeout: 5000,
            }
          )
          const finalOrderNote = finalCheckResponse.data?.order?.note || ''
          if (finalOrderNote.includes(emailSentMarker)) {
            console.log(
              `⏭️ Email already sent for order ${shopifyOrder.id} (final check before sending), skipping duplicate`
            )
            return response.ok({
              message: 'Email already sent for this order',
              orderId: shopifyOrder.id,
              skipped: true,
            })
          }

          // ATOMIC LOCK: Add marker to order note BEFORE sending email (prevents race condition)
          const lockNote = `${finalOrderNote}\n\nPDF_EMAIL_SENT`
          try {
            await this.updateOrderNote(Number(shopifyOrder.id), lockNote)
            console.log(`🔒 Lock acquired: Added PDF_EMAIL_SENT marker to order ${shopifyOrder.id}`)
          } catch (lockError: any) {
            console.warn(`⚠️ Could not add lock marker: ${lockError.message}`)
            // Continue anyway - better to send duplicate than miss email
          }
        }
      } catch (finalCheckError: any) {
        console.warn(`⚠️ Could not perform final duplicate check: ${finalCheckError.message}`)
        // Continue anyway - better to send duplicate than miss email
      }

      // Send email via Mailjet
      console.log('📤 Sending email via Mailjet...')
      await this.sendEmailViaShopify(customerEmail, pdfBuffer, shopifyOrder)

      console.log('✅ PDF email sent successfully!')

      return response.ok({
        message: 'PDF email sent successfully',
        orderId: shopifyOrder.id,
        customerEmail,
      })
    } catch (error: any) {
      console.error('❌ PDF Email Error:', error.message)
      console.error('Stack trace:', error.stack)

      // If PDF was created but upload failed, still update order note
      if (error.message.includes('Failed to upload PDF')) {
        const orderId = shopifyOrder.id
        if (orderId) {
          try {
            const fallbackNote = `PDF was created from your uploaded image but could not be uploaded to Shopify. Please contact support for PDF download. Order ID: ${orderId}`
            await this.updateOrderNote(Number(orderId), fallbackNote)
            console.log(`✅ Order note updated with fallback message`)
          } catch (noteError: any) {
            console.warn(`⚠️ Could not update order note: ${noteError.message}`)
          }
        }
      }

      return response.internalServerError({
        message: 'Failed to process PDF email',
        error: error.message,
        orderId: shopifyOrder?.id,
      })
    }
  }

  /**
   * Convert image buffer to PDF - uses the EXACT uploaded image
   */
  private async convertImageToPdf(imageBuffer: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: 'A4',
          margin: 0,
        })

        const buffers: Buffer[] = []
        doc.on('data', buffers.push.bind(buffers))
        doc.on('end', () => {
          const pdfBuffer = Buffer.concat(buffers)
          resolve(pdfBuffer)
        })
        doc.on('error', reject)

        // A4 dimensions in points
        const a4Width = 595.28
        const a4Height = 841.89

        // Add the EXACT uploaded image to PDF
        // fit option maintains aspect ratio and fits image within A4
        doc.image(imageBuffer, {
          fit: [a4Width, a4Height],
          align: 'center',
          valign: 'center',
        })

        doc.end()
      } catch (error) {
        console.error('❌ PDF conversion error:', error)
        reject(error)
      }
    })
  }

  /**
   * Send email with PDF attachment directly to customer via Mailjet API v3.1
   * ONLY for variant ID 46706798985382
   */
  private async sendEmailViaShopify(
    customerEmail: string,
    pdfBuffer: Buffer,
    shopifyOrder: any
  ): Promise<void> {
    // FINAL SECURITY CHECK: Verify variant ID before sending email
    const PDF_EMAIL_VARIANT_ID = '46706798985382'
    const hasPdfEmailVariant = shopifyOrder.line_items?.some(
      (item: any) => String(item.variant_id) === PDF_EMAIL_VARIANT_ID
    )

    if (!hasPdfEmailVariant) {
      const errorMsg = `SECURITY: Cannot send email - Order ${shopifyOrder.id} does not contain variant ${PDF_EMAIL_VARIANT_ID}`
      console.error(`❌ ${errorMsg}`)
      throw new Error(errorMsg)
    }

    const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN

    // Mailjet configuration from .env
    const mailjetApiKey = Env.get('MAILJET_API_KEY') || process.env.MAILJET_API_KEY
    const mailjetApiSecret = Env.get('MAILJET_API_SECRET') || process.env.MAILJET_API_SECRET
    const mailjetFromEmail =
      Env.get('MAILJET_FROM_EMAIL') || process.env.MAILJET_FROM_EMAIL || 'info@memoraya.com'
    const mailjetFromName =
      Env.get('MAILJET_FROM_NAME') || process.env.MAILJET_FROM_NAME || 'Abendsoft'

    if (!mailjetApiKey || !mailjetApiSecret) {
      throw new Error(
        'Mailjet credentials not configured. Please check MAILJET_API_KEY and MAILJET_API_SECRET in .env'
      )
    }

    const orderId = shopifyOrder.id
    const orderName = shopifyOrder.name || `#${shopifyOrder.order_number || orderId}`

    console.log(`📧 Sending PDF via Mailjet to customer email: ${customerEmail}`)
    console.log(`📎 PDF size: ${pdfBuffer.length} bytes`)
    console.log(`📦 Order: ${orderName}`)

    try {
      // Prepare email content
      const orderNumber = shopifyOrder.order_number || orderId
      const customerName =
        shopifyOrder.customer?.first_name ||
        shopifyOrder.billing_address?.first_name ||
        'Valued Customer'

      // Convert PDF buffer to base64 for Mailjet attachment
      const pdfBase64 = pdfBuffer.toString('base64')

      // Mailjet API v3.1 endpoint
      const endpoint = 'https://api.mailjet.com/v3.1/send'

      // Prepare email payload for Mailjet API v3.1
      const payload = {
        Messages: [
          {
            From: {
              Email: mailjetFromEmail,
              Name: mailjetFromName,
            },
            To: [
              {
                Email: customerEmail,
              },
            ],
            Subject: `Your Custom PDF - Order ${orderNumber}`,
            TextPart: `
Thank You for Your Order!

Dear ${customerName},

Your custom PDF file has been created from your uploaded image and is attached to this email.

Order Number: ${orderNumber}

This PDF contains the exact image you uploaded during checkout.

If you have any questions or concerns, please don't hesitate to contact us.

Best regards,
${mailjetFromName}
            `.trim(),
            HTMLPart: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">Thank You for Your Order!</h2>
            <p>Dear ${customerName},</p>
            <p>Your custom PDF file has been created from your uploaded image and is attached to this email.</p>
            <p><strong>Order Number:</strong> ${orderNumber}</p>
            <p>This PDF contains the exact image you uploaded during checkout.</p>
            <p>If you have any questions or concerns, please don't hesitate to contact us.</p>
            <br>
            <p>Best regards,<br>${mailjetFromName}</p>
          </div>
            `.trim(),
            Attachments: [
              {
                ContentType: 'application/pdf',
                Filename: `custom-print-order-${orderNumber}.pdf`,
                Base64Content: pdfBase64,
              },
            ],
          },
        ],
      }

      console.log(`📤 Sending to Mailjet API: ${endpoint}`)
      console.log(`📋 Payload prepared (PDF attachment: ${pdfBuffer.length} bytes)`)

      // Send email via Mailjet API v3.1
      // Mailjet uses Basic Auth: base64(api_key:api_secret)
      const authString = Buffer.from(`${mailjetApiKey}:${mailjetApiSecret}`).toString('base64')

      const mailjetResponse = await axios.post(endpoint, payload, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${authString}`,
        },
        timeout: 30000,
      })

      console.log(`✅ PDF email sent successfully via Mailjet!`)
      console.log(`   📧 To: ${customerEmail}`)
      console.log(`   📎 PDF: ${pdfBuffer.length} bytes`)
      console.log(`   📬 Response:`, JSON.stringify(mailjetResponse.data, null, 2))

      // Update order note to inform customer and mark as sent (prevent duplicates)
      if (orderId && storeDomain && accessToken) {
        const emailNote = `Your custom PDF file (created from your uploaded image) has been sent to your email address: ${customerEmail}\n\nThis PDF contains the exact image you uploaded during checkout.\n\nThank you for your order!\n\nPDF_EMAIL_SENT`

        try {
          await this.updateOrderNote(Number(orderId), emailNote)
          console.log(`✅ Order note updated with email sent marker`)
        } catch (noteError: any) {
          console.warn(`⚠️ Could not update order note: ${noteError.message}`)
        }
      }

      console.log(`✅ PDF email process completed!`)
    } catch (error: any) {
      console.error(`❌ Failed to send PDF email via Mailjet: ${error.message}`)
      if (error.response) {
        console.error(`   Status: ${error.response.status}`)
        console.error(`   Status Text: ${error.response.statusText}`)
        console.error(`   Response Data:`, JSON.stringify(error.response.data, null, 2))
      }
      throw new Error(`Failed to send PDF email: ${error.message}`)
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
