# Testing Guide: Checkout & Image Attachment

## Prerequisites

1. **Start the server:**
   ```bash
   npm run dev
   # Server runs on http://localhost:3333 (or PORT from .env)
   ```

2. **Environment Variables Required:**
   - `SHOPIFY_STORE_DOMAIN` - Your Shopify store domain (e.g., `umer-develpment.myshopify.com`)
   - `SHOPIFY_ACCESS_TOKEN` - Your Shopify Admin API access token

---

## Test 1: Create Checkout URL (Without Image)

### Using cURL:

```bash
curl -X POST http://localhost:3333/api/v1/checkout \
  -H "Content-Type: multipart/form-data" \
  -F "data={\"line_items\":[{\"variant_id\":123456789,\"quantity\":1}],\"customer_email\":\"test@example.com\",\"shipping_first_name\":\"John\",\"shipping_last_name\":\"Doe\",\"shipping_address1\":\"123 Main St\",\"shipping_city\":\"New York\",\"shipping_province\":\"NY\",\"shipping_country\":\"US\",\"shipping_zip\":\"10001\",\"location\":\"New York\",\"date\":\"2024-01-15\",\"time\":\"10:00 AM\"}"
```

### Using Postman:

1. **Method:** `POST`
2. **URL:** `http://localhost:3333/api/v1/checkout`
3. **Body:** Select `form-data`
4. **Add field:**
   - Key: `data` (type: Text)
   - Value:
   ```json
   {
     "line_items": [
       {
         "variant_id": 123456789,
         "quantity": 1
       }
     ],
     "customer_email": "test@example.com",
     "shipping_first_name": "John",
     "shipping_last_name": "Doe",
     "shipping_address1": "123 Main St",
     "shipping_city": "New York",
     "shipping_province": "NY",
     "shipping_country": "US",
     "shipping_zip": "10001",
     "location": "New York",
     "date": "2024-01-15",
     "time": "10:00 AM",
     "color": "Blue",
     "size": "Large"
   }
   ```

### Expected Response:

```json
{
  "code": 201,
  "message": "Draft order created successfully",
  "checkoutUrl": "https://umer-develpment.myshopify.com/73028600037/invoices/f1915671e777ccd6f4c2ed048ff34f50",
  "draftOrderId": "gid://shopify/DraftOrder/123456789"
}
```

**✅ Save the `checkoutUrl` and `draftOrderId` for the next test!**

---

## Test 2: Attach Image to Checkout URL

### Using cURL:

```bash
curl -X POST http://localhost:3333/api/v1/checkout/image \
  -F "checkout_url=https://umer-develpment.myshopify.com/73028600037/invoices/f1915671e777ccd6f4c2ed048ff34f50" \
  -F "image=@/path/to/your/image.jpg"
```

**OR using draftOrderId (more reliable):**

```bash
curl -X POST http://localhost:3333/api/v1/checkout/image \
  -F "draft_order_id=gid://shopify/DraftOrder/123456789" \
  -F "image=@/path/to/your/image.jpg"
```

### Using Postman:

1. **Method:** `POST`
2. **URL:** `http://localhost:3333/api/v1/checkout/image`
3. **Body:** Select `form-data`
4. **Add fields:**
   - Key: `checkout_url` (type: Text)
     - Value: `https://umer-develpment.myshopify.com/73028600037/invoices/f1915671e777ccd6f4c2ed048ff34f50`
   - Key: `image` (type: File)
     - Value: Select your image file

**OR using draftOrderId:**

   - Key: `draft_order_id` (type: Text)
     - Value: `gid://shopify/DraftOrder/123456789`
   - Key: `image` (type: File)
     - Value: Select your image file

### Expected Response:

```json
{
  "message": "Checkout image attached successfully",
  "checkoutUrl": "https://umer-develpment.myshopify.com/73028600037/invoices/f1915671e777ccd6f4c2ed048ff34f50",
  "draftOrderId": "gid://shopify/DraftOrder/123456789",
  "imageUrl": "https://cdn.shopify.com/s/files/1/1234/5678/files/uploaded_image.jpg"
}
```

---

## Test 3: Verify Image Was Added

### Option A: Check Shopify Admin
1. Go to Shopify Admin → Orders → Draft Orders
2. Find the draft order by ID or invoice URL
3. Check line items - they should have `image_url` in custom attributes
4. Check order note - should contain `CUSTOM_IMAGE_URL:https://...`

### Option B: Use Shopify GraphQL API

```bash
curl -X POST https://YOUR_STORE.myshopify.com/admin/api/2024-07/graphql.json \
  -H "Content-Type: application/json" \
  -H "X-Shopify-Access-Token: YOUR_ACCESS_TOKEN" \
  -d '{
    "query": "query { draftOrder(id: \"gid://shopify/DraftOrder/123456789\") { lineItems(first: 10) { edges { node { id customAttributes { key value } } } } note } }"
  }'
```

---

## Test 4: Complete Workflow (End-to-End)

### Step 1: Create Checkout
```bash
# Save response to variable
RESPONSE=$(curl -X POST http://localhost:3333/api/v1/checkout \
  -F "data={\"line_items\":[{\"variant_id\":123456789,\"quantity\":1}],\"customer_email\":\"test@example.com\",\"shipping_first_name\":\"John\",\"shipping_last_name\":\"Doe\",\"shipping_address1\":\"123 Main St\",\"shipping_city\":\"New York\",\"shipping_province\":\"NY\",\"shipping_country\":\"US\",\"shipping_zip\":\"10001\"}")

# Extract checkoutUrl (requires jq or manual copy)
echo $RESPONSE | jq -r '.checkoutUrl'
```

### Step 2: Wait (simulate image generation)
```bash
# In real scenario, your system generates custom image here
sleep 5  # Simulate processing time
```

### Step 3: Attach Image
```bash
curl -X POST http://localhost:3333/api/v1/checkout/image \
  -F "checkout_url=YOUR_CHECKOUT_URL_FROM_STEP_1" \
  -F "image=@/path/to/generated/image.jpg"
```

---

## Testing with JavaScript/Node.js

```javascript
import FormData from 'form-data';
import fs from 'fs';
import axios from 'axios';

const API_BASE = 'http://localhost:3333/api/v1';

// Step 1: Create checkout
async function createCheckout() {
  const formData = new FormData();
  formData.append('data', JSON.stringify({
    line_items: [
      { variant_id: 123456789, quantity: 1 }
    ],
    customer_email: 'test@example.com',
    shipping_first_name: 'John',
    shipping_last_name: 'Doe',
    shipping_address1: '123 Main St',
    shipping_city: 'New York',
    shipping_province: 'NY',
    shipping_country: 'US',
    shipping_zip: '10001',
    location: 'New York',
    date: '2024-01-15',
    time: '10:00 AM'
  }));

  const response = await axios.post(`${API_BASE}/checkout`, formData, {
    headers: formData.getHeaders()
  });

  console.log('✅ Checkout created:', response.data);
  return response.data;
}

// Step 2: Attach image
async function attachImage(checkoutUrl, imagePath) {
  const formData = new FormData();
  formData.append('checkout_url', checkoutUrl);
  formData.append('image', fs.createReadStream(imagePath));

  const response = await axios.post(`${API_BASE}/checkout/image`, formData, {
    headers: formData.getHeaders()
  });

  console.log('✅ Image attached:', response.data);
  return response.data;
}

// Run workflow
(async () => {
  try {
    // Step 1: Create checkout
    const checkout = await createCheckout();
    const { checkoutUrl, draftOrderId } = checkout;

    // Step 2: Simulate image generation delay
    console.log('⏳ Generating custom image...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Step 3: Attach image
    await attachImage(checkoutUrl, './test-image.jpg');
    
    console.log('✅ Workflow complete!');
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
})();
```

---

## Common Issues & Solutions

### Issue: "Draft order not found for provided checkout URL"
**Solution:**
- Use `draft_order_id` instead of `checkout_url` (more reliable)
- Ensure the draft order hasn't been converted to a paid order
- Check that `SHOPIFY_STORE_DOMAIN` matches the store in the checkout URL

### Issue: "Missing Shopify configuration"
**Solution:**
- Verify `.env` file has `SHOPIFY_STORE_DOMAIN` and `SHOPIFY_ACCESS_TOKEN`
- Restart server after updating `.env`

### Issue: Image upload fails
**Solution:**
- Check image file exists and is readable
- Verify file size is within Shopify limits
- Check Shopify API access token has proper permissions

---

## Expected Console Logs

When testing, you should see logs like:

```
🛒 Received Checkout Request
✅ Parsed Body: { line_items: [...] }
🧠 Creating Draft Order (without image for fast checkout)...
✅ Draft Order created successfully
🔗 Invoice URL: https://...

🖼️ Received request to attach checkout image
📍 Invoice URL: https://...
🔍 Searching for draft order by invoice URL...
🔎 Starting search for invoice URL: https://...
📋 Checking 10 draft orders (total: 10)...
✅ Found draft order match: ID 123456789
✅ Found draft order: gid://shopify/DraftOrder/123456789
📥 Fetching draft order details...
📤 Uploading image to Shopify...
✅ Uploaded Image URL: https://cdn.shopify.com/...
💾 Updating draft order with image...
✅ Checkout image attached successfully
```

---

## Quick Test Script

Save as `test-checkout.sh`:

```bash
#!/bin/bash

API_URL="http://localhost:3333/api/v1"
IMAGE_PATH="./test-image.jpg"

echo "🧪 Step 1: Creating checkout..."
CHECKOUT_RESPONSE=$(curl -s -X POST "$API_URL/checkout" \
  -F "data={\"line_items\":[{\"variant_id\":123456789,\"quantity\":1}],\"customer_email\":\"test@example.com\",\"shipping_first_name\":\"John\",\"shipping_last_name\":\"Doe\",\"shipping_address1\":\"123 Main St\",\"shipping_city\":\"New York\",\"shipping_province\":\"NY\",\"shipping_country\":\"US\",\"shipping_zip\":\"10001\"}")

CHECKOUT_URL=$(echo $CHECKOUT_RESPONSE | grep -o '"checkoutUrl":"[^"]*' | cut -d'"' -f4)
DRAFT_ORDER_ID=$(echo $CHECKOUT_RESPONSE | grep -o '"draftOrderId":"[^"]*' | cut -d'"' -f4)

echo "✅ Checkout created: $CHECKOUT_URL"
echo "📋 Draft Order ID: $DRAFT_ORDER_ID"

echo ""
echo "⏳ Waiting 2 seconds (simulating image generation)..."
sleep 2

echo ""
echo "🧪 Step 2: Attaching image..."
IMAGE_RESPONSE=$(curl -s -X POST "$API_URL/checkout/image" \
  -F "draft_order_id=$DRAFT_ORDER_ID" \
  -F "image=@$IMAGE_PATH")

echo "✅ Image attached!"
echo "$IMAGE_RESPONSE" | jq '.'
```

Make it executable and run:
```bash
chmod +x test-checkout.sh
./test-checkout.sh
```

