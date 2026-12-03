package com.becq.qamanager.crm.client;

import java.math.BigDecimal;
import java.util.Optional;

/**
 * What a client still owes. The Accounts module implements this as a bean; until then the client page shows
 * "Coming soon". Only ADMIN and ACCOUNTS ever receive the value.
 */
public interface OutstandingProvider {

	Optional<BigDecimal> outstanding(long clientId);
}
