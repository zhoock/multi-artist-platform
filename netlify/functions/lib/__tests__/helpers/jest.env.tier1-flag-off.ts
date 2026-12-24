/**
 * PR-10 tier1/tier3 Jest env — SUBSCRIPTION_AUTO_RENEW_ENABLED=false
 */
import './jest.env.tier1-database';

process.env.SUBSCRIPTION_AUTO_RENEW_ENABLED = 'false';
process.env.NETLIFY_DEV = 'true';
process.env.CONTEXT = 'dev';
process.env.NODE_ENV = 'test';
process.env.YOOKASSA_TEST_MODE = 'true';
/** Parallel fulfillment tests (webhook + poll) need >2 connections (tx + nested queries). */
if (!process.env.PG_POOL_MAX?.trim()) {
  process.env.PG_POOL_MAX = '10';
}
