import type {
  CustomerOption,
  DeliveryAddressId,
  SnapshotData,
} from "./salesCreateTypes";

export const buildSnapshotData = (
  customer: CustomerOption | undefined,
  deliveryAddressId: DeliveryAddressId,
): SnapshotData => {
  if (!customer) {
    return {};
  }

  if (deliveryAddressId === "primary") {
    return {
      snapshot_customer_name: customer.name,
      snapshot_customer_contact: customer.contact,
      snapshot_customer_phone: customer.phone,
      snapshot_customer_address: customer.address,
    };
  }

  const address = customer.addresses?.find(
    (item) => item.id === deliveryAddressId,
  );
  if (!address) {
    return {
      snapshot_customer_name: customer.name,
      snapshot_customer_contact: customer.contact,
      snapshot_customer_phone: customer.phone,
      snapshot_customer_address: customer.address,
    };
  }

  return {
    snapshot_customer_name: customer.name,
    snapshot_customer_contact: address.contactPerson || customer.contact,
    snapshot_customer_phone: address.contactPhone || customer.phone,
    snapshot_customer_address: address.address,
  };
};
