import env from '#start/env'
import axios from 'axios'

const SHOPIFY_API_URL = env.get('SHOPIFY_API_URL')
const SHOPIFY_ACCESS_TOKEN = env.get('SHOPIFY_ACCESS_TOKEN')

const hearders = {
  'Content-Type': 'application/json',
  'X-Shopify-Access-Token': SHOPIFY_ACCESS_TOKEN,
}

export const usePost = async (endpoint: string, params: any) => {
  return await axios.post(SHOPIFY_API_URL + endpoint, params, { headers: hearders })
}

export const useGet = async (endpoint: string) => {
  return await axios.get(SHOPIFY_API_URL + endpoint, { headers: hearders })
}

export const usePut = async (endpoint: string, params: any) => {
  return await axios.put(SHOPIFY_API_URL + endpoint, params, { headers: hearders })
}
