import { installErrorReporter } from '../utils/errorReporter';
import { openLinkPage } from './openLinkPage';

installErrorReporter();
void openLinkPage(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
