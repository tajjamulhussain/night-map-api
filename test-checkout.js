/**
 * Quick test script for checkout and image attachment
 * 
 * Usage:
 *   node test-checkout.js
 * 
 * Make sure to:
 *   1. Update VARIANT_ID with a real Shopify variant ID
 *   2. Update IMAGE_PATH with path to a test image
 *   3. Server is running on http://localhost:3333
 */

import FormData from 'form-data'
import fs from 'fs'
import axios from 'axios'

const API_BASE = 'http://localhost:3333/api/v1'

// ⚙️ CONFIGURATION - Update these values
const VARIANT_ID = 123456789 // Replace with your Shopify variant ID
const IMAGE_PATH = './test-image.jpg' // Replace with path to test image
const CUSTOMER_EMAIL = 'test@example.com'

// Test data
const checkoutData = {
  line_items: [
    {
      variant_id: VARIANT_ID,
      quantity: 1,
    },
  ],
  customer_email: CUSTOMER_EMAIL,
  shipping_first_name: 'John',
  shipping_last_name: 'Doe',
  shipping_address1: '123 Main St',
  shipping_city: 'New York',
  shipping_province: 'NY',
  shipping_country: 'US',
  shipping_zip: '10001',
  location: 'New York',
  date: '2024-01-15',
  time: '10:00 AM',
  color: 'Blue',
  size: 'Large',
}

async function testCheckout() {
  console.log('\n🧪 TEST 1: Creating Checkout (without image)')
  console.log('='.repeat(50))

  try {
    const formData = new FormData()
    formData.append('data', JSON.stringify(checkoutData))

    const response = await axios.post(`${API_BASE}/checkout`, formData, {
      headers: formData.getHeaders(),
    })

    console.log('✅ Success!')
    console.log('📋 Response:', JSON.stringify(response.data, null, 2))

    return response.data
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message)
    throw error
  }
}

async function testAttachImage(checkoutUrl, draftOrderId) {
  console.log('\n🧪 TEST 2: Attaching Image to Checkout')
  console.log('='.repeat(50))

  // Check if image file exists
  if (!fs.existsSync(IMAGE_PATH)) {
    console.error(`❌ Image file not found: ${IMAGE_PATH}`)
    console.log('💡 Please update IMAGE_PATH in the script')
    return null
  }

  try {
    const formData = new FormData()
    
    // Use draftOrderId if available (more reliable), otherwise use checkoutUrl
    if (draftOrderId) {
      console.log(`📌 Using draftOrderId: ${draftOrderId}`)
      formData.append('draft_order_id', draftOrderId)
    } else if (checkoutUrl) {
      console.log(`📌 Using checkoutUrl: ${checkoutUrl}`)
      formData.append('checkout_url', checkoutUrl)
    } else {
      throw new Error('No checkoutUrl or draftOrderId provided')
    }

    formData.append('image', fs.createReadStream(IMAGE_PATH))

    console.log('⏳ Uploading image...')
    const response = await axios.post(`${API_BASE}/checkout/image`, formData, {
      headers: formData.getHeaders(),
    })

    console.log('✅ Success!')
    console.log('📋 Response:', JSON.stringify(response.data, null, 2))

    return response.data
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message)
    if (error.response?.status === 404) {
      console.log('\n💡 Tip: Make sure the draft order still exists and hasn\'t been converted to a paid order')
    }
    throw error
  }
}

async function runTests() {
  console.log('🚀 Starting Checkout & Image Attachment Tests')
  console.log('='.repeat(50))
  console.log(`API Base URL: ${API_BASE}`)
  console.log(`Variant ID: ${VARIANT_ID}`)
  console.log(`Image Path: ${IMAGE_PATH}`)

  try {
    // Step 1: Create checkout
    const checkoutResult = await testCheckout()
    const { checkoutUrl, draftOrderId } = checkoutResult

    if (!checkoutUrl) {
      throw new Error('No checkoutUrl returned from checkout creation')
    }

    // Step 2: Simulate delay (image generation in background)
    console.log('\n⏳ Simulating image generation delay (2 seconds)...')
    await new Promise((resolve) => setTimeout(resolve, 2000))

    // Step 3: Attach image
    await testAttachImage(checkoutUrl, draftOrderId)

    console.log('\n' + '='.repeat(50))
    console.log('✅ All tests completed successfully!')
    console.log('='.repeat(50))
    console.log('\n📝 Next steps:')
    console.log(`   1. Visit checkout URL: ${checkoutUrl}`)
    console.log('   2. Verify image appears in line items')
    console.log('   3. Complete checkout to test full flow')
  } catch (error) {
    console.log('\n' + '='.repeat(50))
    console.error('❌ Tests failed!')
    console.log('='.repeat(50))
    process.exit(1)
  }
}

// Run tests
runTests()

