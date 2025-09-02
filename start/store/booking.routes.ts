import router from '@adonisjs/core/services/router'

const BookingController = () => import('#controllers/booking_contoller')

router
  .group(() => {
    router.post('/booking', [BookingController, 'orderCreate'])
    router.post('/checkout', [BookingController, 'orderCheckout'])

    router.get('/booking', [BookingController, 'index'])
    router.post('/booking/:id', [BookingController, 'orderCancel'])
  })
  .prefix('api/v1')
