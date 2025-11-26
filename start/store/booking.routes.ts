import router from '@adonisjs/core/services/router'

const BookingController = () => import('#controllers/booking_contoller')

router
  .group(() => {
    // router.post('/booking', [BookingController, 'orderCreate'])
    router.post('webhooks/order-paid', [BookingController, 'shopifyOrderPaid'])
    router.post('webhooks/orders-update', [BookingController, 'shopifyOrderUpdate'])
    router.post('/checkout', [BookingController, 'orderCheckout'])
    router.post('/checkout/image', [BookingController, 'attachCheckoutImage'])
    // router.post('/upload', [BookingController, 'uploadImage'])

    // router.get('/booking', [BookingController, 'index'])
    // router.post('/booking/:id', [BookingController, 'orderCancel'])
  })
  .prefix('api/v1')
