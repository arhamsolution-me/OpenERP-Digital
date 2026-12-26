-- Auth can populate app metadata after inserting the identity.
create trigger bind_kitchen_metadata after update of raw_app_meta_data on auth.users
 for each row when (old.raw_app_meta_data->>'chef_workspace' is null and new.raw_app_meta_data->>'chef_workspace' is not null)
 execute function erp_private.register_chef();
